import OAuth from '@node-oauth/oauth2-server'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { aiConfiguration, aiCredential, aiDatabase, aiJson, aiScope, readLimitedBody } from '../server/ai-config.js'
import { aiEventsKey, registerDeadlineEvents } from '../server/ai-deadline-events.js'
import { oauthServer } from '../server/ai-oauth.js'
import { uploadAiCompanyLogo } from '../server/ai-company-logo.js'
import { addDays, seoulDay } from '../server/calendar-events.js'

const text = (max: number) => z.string().trim().min(1).max(max)
const postingUrl = z.url({ protocol: /^https?$/ }).max(2048).refine(value => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return !url.username && !url.password
})
const date = z.iso.date()
const result = (data: Record<string, unknown>): CallToolResult => ({
  structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }],
})
const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] })
const summaries = z.array(z.object({
  id: z.uuid(), company_name: z.string(), title: z.string().nullable(), status: z.string(),
  deadline_on: date.nullable(), deadline_at: z.string().nullable(),
}))
const schedule = z.object({
  truncated: z.boolean(),
  events: z.array(z.object({
    application_id: z.uuid(), company_name: z.string(), title: z.string().nullable(),
    kind: z.string(), label: z.string().nullable(), event_on: date,
    starts_at: z.string().nullable(), ends_at: z.string().nullable(),
  })),
})

export default {
  async fetch(request: Request) {
    const config = aiConfiguration()
    const url = new URL(request.url)
    if (!config || url.origin !== config.origin) return aiJson({ error: 'unavailable' }, 503)
    const discovery = config.origin + '/.well-known/oauth-protected-resource/api/mcp'
    if (request.method === 'GET' && url.searchParams.get('discovery') === '1') {
      return aiJson({ resource: config.resource, authorization_servers: [config.origin], scopes_supported: [aiScope] })
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const origin = request.headers.get('origin')
    if (origin && origin !== config.origin) return aiJson({ error: 'forbidden' }, 403)
    const authorization = request.headers.get('authorization')
    const unauthorized = () => aiJson({ error: 'unauthorized' }, 401, {
      'WWW-Authenticate': `Bearer resource_metadata="${discovery}", scope="${aiScope}"`,
    })
    const secret = authorization?.match(/^Bearer (\S+)$/i)?.[1]
    if (!secret || !aiCredential.test(secret)) return unauthorized()
    const db = aiDatabase(config)
    let connection: string
    try {
      const token = await oauthServer(config, db).authenticate(new OAuth.Request({
        method: 'POST', headers: { authorization }, query: {}, body: {},
      }), new OAuth.Response(), { scope: [aiScope] })
      connection = z.uuid().parse(token.user.connection)
    } catch (error) {
      return error instanceof OAuth.OAuthError && error.code < 500
        ? unauthorized() : aiJson({ error: 'unavailable' }, 503)
    }

    const body = await readLimitedBody(request)
    if (body === null) return aiJson({ error: 'request_too_large' }, 413)
    const applicationUrl = (id: string) => config.origin + '/applications/' + id
    const server = new McpServer({ name: 'next-role', version: '1.0.0' }, {
      instructions: 'Use the returned Next Role link when presenting records. A draft awaits explicit review and saving inside Next Role.',
    })
    const eventKey = aiEventsKey()
    if (eventKey) registerDeadlineEvents(server,db,connection,eventKey)
    const authMeta = { securitySchemes: [{ type: 'oauth2', scopes: [aiScope] }] }
    const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true }
    server.registerTool('search_applications', {
      title: '공고 검색', description: '보관되지 않은 공고의 회사, 공고명, 상태와 마감일을 최대 25개 조회합니다.',
      inputSchema: { query: text(120).optional() }, annotations: readOnly, _meta: authMeta,
    }, async ({ query }) => {
      const { data, error } = await db.rpc('ai_application_summaries', { connection, keyword: query ?? '' })
      const parsed = summaries.safeParse(data)
      if (error || !parsed.success) return failure('공고를 불러오지 못했어요.')
      return result({ applications: parsed.data.map(({ id, ...entry }) => ({ ...entry, url: applicationUrl(id) })) })
    })
    server.registerTool('list_schedule', {
      title: '마감·전형 일정 조회', description: '한국 날짜 기준으로 공고 마감일과 전형 일정을 조회합니다. 종료일은 포함하지 않습니다.',
      inputSchema: { from: date.optional(), to: date.optional() }, annotations: readOnly, _meta: authMeta,
    }, async ({ from = seoulDay(), to = addDays(from, 7) }) => {
      if (to <= from || to > addDays(from, 42)) return failure('종료일은 시작일 이후 42일 안으로 지정해 주세요.')
      const { data, error } = await db.rpc('ai_schedule', { connection, range_start: from, range_end: to })
      const parsed = schedule.safeParse(data)
      if (error || !parsed.success) return failure('일정을 불러오지 못했어요.')
      return result({ ...parsed.data, timezone: 'Asia/Seoul', from, to,
        events: parsed.data.events.map(({ application_id, ...entry }) => ({ ...entry, url: applicationUrl(application_id) })),
      })
    })
    server.registerTool('create_application_draft', {
      title: '공고 가져오기 초안 만들기', description: '공고에서 확인한 정보로 검토 링크를 만듭니다. 사용자가 링크에서 내용을 확인하고 저장합니다.',
      inputSchema: {
        company_name: text(120), title: text(160).optional(), posting_url: postingUrl.optional(),
        role: text(120).optional(), region: text(120).optional(), deadline_on: date.optional(),
        deadline_at: z.iso.datetime({ offset: true }).optional(),
      },
      _meta: authMeta,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    }, async (fields) => {
      if (fields.deadline_on && fields.deadline_at) return failure('날짜와 시각 중 하나만 지정해 주세요.')
      const { data, error } = await db.rpc('ai_save_draft', { connection, draft_fields: fields })
      if (error?.code === '54000') return failure('검토 대기 초안이 50개예요. 초안 만료 후 다시 시도해 주세요.')
      const id = z.uuid().safeParse(data)
      if (error || !id.success) return failure('초안을 만들지 못했어요.')
      return result({ status: 'pending_review', review_url: config.origin + '/applications/import?draft=' + id.data })
    })
    if (process.env.NEXT_ROLE_MCP_AUTO_ADD_ENABLED === 'true') {
      server.registerTool('add_discovered_application', {
        title: '발굴한 새 공고 등록',
        description: '접수 중임을 공개 원문에서 확인한 적합한 공고를 검토 중으로 등록합니다. 이미 등록됐거나 중복 여부가 불명확한 공고는 건너뜁니다. 회사 공식 사이트나 공식 채용 페이지에서 확인한 로고 이미지 URL을 선택적으로 추가할 수 있습니다.',
        inputSchema: {
          company_name: text(120), title: text(160), posting_url: postingUrl.refine(url => url.startsWith('https://')),
          match_reason: text(500), company_logo_url: postingUrl.refine(url => url.startsWith('https://')).optional(),
          role: text(120).optional(), region: text(120).optional(),
          deadline_on: date.optional(), deadline_at: z.iso.datetime({ offset: true }).optional(),
        },
        _meta: authMeta,
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
      }, async ({ match_reason, posting_url, company_logo_url, ...fields }) => {
        if (fields.deadline_on && fields.deadline_at) return failure('날짜와 시각 중 하나만 지정해 주세요.')
        if (fields.deadline_on && fields.deadline_on < seoulDay() ||
          fields.deadline_at && Date.parse(fields.deadline_at) <= Date.now()) return failure('이미 마감된 공고예요.')

        const canonical = new URL(posting_url)
        canonical.hash = ''
        for (const parameter of [...canonical.searchParams.keys()]) {
          if (/^utm_/i.test(parameter) || ['gclid', 'fbclid'].includes(parameter)) canonical.searchParams.delete(parameter)
        }
        const { data, error } = await db.rpc('ai_add_discovered_application', {
          connection, discovered_fields: { ...fields, posting_url: canonical.href, notes: match_reason },
        })
        const saved = z.object({
          status: z.enum(['created', 'skipped_existing']), application_id: z.uuid().optional(),
        }).safeParse(data)
        if (error || !saved.success) return failure('공고 자동 등록을 완료하지 못했어요.')
        const logoStatus = saved.data.status === 'created' && saved.data.application_id && company_logo_url
          ? await uploadAiCompanyLogo(db, connection, saved.data.application_id, company_logo_url)
          : undefined
        return result({
          status: saved.data.status,
          ...(logoStatus && { logo_status: logoStatus }),
          ...(saved.data.application_id && { url: applicationUrl(saved.data.application_id) }),
        })
      })
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    await server.connect(transport)
    try {
      return await transport.handleRequest(new Request(request.url, { method: 'POST', headers: request.headers, body }))
    } finally {
      await server.close()
    }
  },
}
