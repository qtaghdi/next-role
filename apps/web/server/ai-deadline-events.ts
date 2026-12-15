import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { callbackUrl, postWebhook, webhookSecret } from './ai-event-webhook.js'
import { addDays, seoulDay } from './calendar-events.js'
import { protectToken, revealToken } from './google-calendar.js'

const eventName = 'application.deadline_soon'
const emptySchema = { type: 'object', additionalProperties: false }
const definition = {
  name: eventName,
  description: '알림을 요청한 미지원 공고의 마감이 오늘 또는 내일이면 한 번 전송합니다. 날짜는 한국 시간 기준입니다.',
  delivery: ['webhook'],
  inputSchema: emptySchema,
  payloadSchema: { type: 'object', properties: {
    company_name: { type: 'string' }, title: { type: ['string', 'null'] },
    deadline_on: { type: 'string' }, deadline_at: { type: ['string', 'null'] }, url: { type: 'string' },
  }, required: ['company_name','title','deadline_on','deadline_at','url'] },
}
const selection = z.object({
  name: z.literal(eventName),
  arguments: z.strictObject({}).optional(),
  delivery: z.object({ mode: z.literal('webhook'), url: z.string().max(2048) }),
})
const subscription = selection.extend({
  ttlMs: z.number().int().positive().nullable().optional(),
  delivery: selection.shape.delivery.extend({ secret: z.string().max(110) }),
})
const hash = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const dayMs = 86_400_000
export const aiEventsKey = () => {
  const raw = process.env.NEXT_ROLE_MCP_EVENT_KEY || process.env.CALENDAR_TOKEN_KEY
  const key = Buffer.from(raw ?? '', 'base64')
  return key.length === 32 && process.env.CRON_SECRET ? key : null
}
export const safeEqual = (left: string, right: string) => {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a,b)
}
const requireOk = (error: unknown) => {
  if (error) throw new McpError(ErrorCode.InternalError, 'Unable to save the event subscription')
}
const validatedUrl = (raw: string) => {
  try { return callbackUrl(raw) }
  catch { throw new McpError(-32015, 'Invalid callback URL', { reason: 'invalid_url' }) }
}

export const registerDeadlineEvents = (server: McpServer, db: SupabaseClient, connection: string, key: Buffer) => {
  const capabilities = { tools: {}, events: {} }
  server.server.registerCapabilities(capabilities)
  server.server.setRequestHandler(z.object({ method: z.literal('events/list') }), async () => ({ events: [definition] }))
  server.server.setRequestHandler(z.object({ method: z.literal('events/subscribe'), params: subscription }), async ({ params }) => {
    try { webhookSecret(params.delivery.secret) }
    catch { throw new McpError(ErrorCode.InvalidParams, 'Invalid callback signing secret') }
    const url = validatedUrl(params.delivery.url)
    const id = 'sub_' + hash(connection, eventName, url.href)
    const existing = await db.from('ai_deadline_subscriptions').select('signing_secret')
      .eq('id',id).eq('connection_id',connection).gt('expires_at',new Date().toISOString()).maybeSingle()
    requireOk(existing.error)
    const sameKey = existing.data && safeEqual(revealToken(existing.data.signing_secret,key,id),params.delivery.secret)
    if (!sameKey) {
      const challenge = randomUUID()
      try {
        const reply = await postWebhook(url,id,'msg_verify_' + randomUUID(),params.delivery.secret,{ type:'verification',challenge })
        const echoed = z.object({ challenge: z.string() }).parse(JSON.parse(reply)).challenge
        if (!safeEqual(challenge,echoed)) throw new Error('Challenge mismatch')
      } catch { throw new McpError(-32015,'Unable to verify the callback',{ reason:'challenge_failed' }) }
    }
    const refreshBefore = new Date(Date.now() + Math.min(params.ttlMs ?? 7 * dayMs, 7 * dayMs)).toISOString()
    const { error } = await db.rpc('ai_save_deadline_subscription',{
      subscription:id, connection, endpoint:url.href,
      secret:protectToken(params.delivery.secret,key,id), expiry:refreshBefore,
    })
    requireOk(error)
    return { id, refreshBefore, cursor:null, truncated:false }
  })
  server.server.setRequestHandler(z.object({ method: z.literal('events/unsubscribe'), params: selection }), async ({params}) => {
    const id = 'sub_' + hash(connection,eventName,validatedUrl(params.delivery.url).href)
    const { error } = await db.from('ai_deadline_subscriptions').delete().eq('id',id).eq('connection_id',connection)
    requireOk(error)
    return {}
  })
}

const subscriber = z.object({ id:z.string(), connection_id:z.uuid(), callback_url:z.string(), signing_secret:z.string() })
const deadline = z.object({
  id:z.uuid(), company_name:z.string(), title:z.string().nullable(),
  deadline_on:z.iso.date().nullable(), deadline_at:z.string().nullable(), deadline_cutoff:z.string(),
})

export const deliverDeadlineEvents = async (db: SupabaseClient, key: Buffer, origin: string, now = new Date()) => {
  const expiry = await db.from('ai_deadline_subscriptions').delete().lte('expires_at',now.toISOString())
  requireOk(expiry.error)
  const { data, error } = await db.from('ai_deadline_subscriptions')
    .select('id,connection_id,callback_url,signing_secret').gt('expires_at',now.toISOString())
  requireOk(error)
  const subscriptions = z.array(subscriber).parse(data)
  let sent = 0
  let failed = 0
  const cutoff = addDays(seoulDay(now),1)
  const results = await Promise.allSettled(subscriptions.map(async (sub) => {
    const response = await db.rpc('ai_deadline_candidates',{ connection:sub.connection_id, through_day:cutoff })
    requireOk(response.error)
    const deadlines = z.array(deadline).parse(response.data)
    const url = callbackUrl(sub.callback_url)
    const secret = revealToken(sub.signing_secret,key,sub.id)
    for (let start = 0; start < deadlines.length; start += 5) {
      const batch = deadlines.slice(start,start + 5)
      const deliveries = await Promise.allSettled(batch.map(async (item) => {
        const eventId = 'evt_' + hash(sub.id,item.id,item.deadline_cutoff)
        const claim = await db.rpc('ai_claim_deadline_event',{ subscription:sub.id,event_key:eventId })
        requireOk(claim.error)
        if (!claim.data) return
        const deadlineDay = item.deadline_on ?? seoulDay(new Date(item.deadline_at ?? item.deadline_cutoff))
        const payload = {
          eventId, name:eventName, timestamp:now.toISOString(), cursor:null,
          data:{ company_name:item.company_name,title:item.title,deadline_on:deadlineDay,
            deadline_at:item.deadline_at,url:origin + '/applications/' + item.id },
        }
        const send = () => postWebhook(url,sub.id,eventId,secret,payload)
        await send().catch(send)
        const saved = await db.from('ai_deadline_deliveries').update({ sent_at:new Date().toISOString() })
          .eq('subscription_id',sub.id).eq('event_id',eventId)
        requireOk(saved.error)
        sent++
      }))
      failed += deliveries.filter(result => result.status === 'rejected').length
    }
  }))
  failed += results.filter(result => result.status === 'rejected').length
  return { sent, failed }
}
