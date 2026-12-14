import { randomBytes, randomUUID } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { addDays, calendarEvent, planCalendarChanges, scheduleSchema, seoulDay } from '../server/calendar-events.js'
import { exchangeGoogleCode, fingerprint, googleCalendar, googleConsent, protectToken, refreshGoogle, revealToken } from '../server/google-calendar.js'

export const maxDuration = 30

const configuration = () => {
  const { CALENDAR_APP_ORIGIN, CALENDAR_GOOGLE_CLIENT_ID, CALENDAR_GOOGLE_CLIENT_SECRET, CALENDAR_TOKEN_KEY,
    VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, CALENDAR_SUPABASE_SERVICE_KEY } = process.env
  if (!CALENDAR_APP_ORIGIN || !CALENDAR_GOOGLE_CLIENT_ID || !CALENDAR_GOOGLE_CLIENT_SECRET || !CALENDAR_TOKEN_KEY
    || !VITE_SUPABASE_URL || !VITE_SUPABASE_PUBLISHABLE_KEY || !CALENDAR_SUPABASE_SERVICE_KEY) return null
  const base = new URL(CALENDAR_APP_ORIGIN)
  if (base.protocol !== 'https:' || base.username || base.password || Buffer.from(CALENDAR_TOKEN_KEY, 'base64').length !== 32) return null
  return {
    origin: base.origin, clientId: CALENDAR_GOOGLE_CLIENT_ID, secret: CALENDAR_GOOGLE_CLIENT_SECRET,
    callback: base.origin + '/api/google-calendar', key: Buffer.from(CALENDAR_TOKEN_KEY, 'base64'),
    database: VITE_SUPABASE_URL, publicKey: VITE_SUPABASE_PUBLISHABLE_KEY, serviceKey: CALENDAR_SUPABASE_SERVICE_KEY,
  }
}
type Config = NonNullable<ReturnType<typeof configuration>>
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const credential = z.object({
  google_subject: z.string(), google_email: z.email(), calendar_id: z.string(), encrypted_token: z.string(),
  last_synced_at: z.string().nullable(), sync_failed: z.boolean(), cleanup_failed: z.boolean(),
})
type Credential = z.infer<typeof credential>
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({ action: z.literal('connect') }),
  z.object({ action: z.literal('sync') }),
  z.object({ action: z.literal('auto-sync') }),
  z.object({ action: z.literal('disconnect') }),
])
const desktopOrigins = ['tauri://localhost', 'https://tauri.localhost', 'http://tauri.localhost']
const check = (error: unknown) => { if (error) throw new Error('Calendar storage request failed') }

const readCalendar = async (db: SupabaseClient, owner: string) => {
  const { data, error } = await db.from('calendar_connections').select(
    'google_subject,google_email,calendar_id,encrypted_token,last_synced_at,sync_failed,cleanup_failed',
  ).eq('owner_id', owner).maybeSingle()
  check(error)
  return data ? credential.parse(data) : null
}
const present = (row: Credential | null) => row ? {
  email: row.google_email, syncedAt: row.last_synced_at, syncFailed: row.sync_failed, cleanupFailed: row.cleanup_failed,
} : null

const withLease = async <T>(db: SupabaseClient, owner: string, work: () => Promise<T>) => {
  const lease = randomUUID()
  const { data, error } = await db.rpc('acquire_calendar_sync_lease', { target_owner: owner, lease_key: lease })
  check(error)
  if (data !== true) return { locked: true } as const
  try { return { locked: false, result: await work() } as const }
  finally { await db.from('calendar_sync_leases').delete().eq('owner_id', owner).eq('lease_id', lease) }
}

const googleFor = async (config: Config, owner: string, row: Credential) =>
  googleCalendar(await refreshGoogle(config, revealToken(row.encrypted_token, config.key, owner)))

const syncStart = (day: string) => day + 'T00:00:00+09:00'
const upcoming = async (actor: SupabaseClient, day: string) => {
  const ranges = await Promise.all([0, 42, 84].map(async offset => {
    const { data, error } = await actor.rpc('workspace_schedule', { range_start: addDays(day, offset), range_end: addDays(day, offset + 42) })
    check(error)
    return scheduleSchema.parse(data).events
  }))
  const events = ranges.flat()
  if (events.length > 300) throw new Error('Calendar sync exceeded capacity')
  return events.map(calendarEvent)
}
const inGroups = async <T>(rows: readonly T[], work: (row: T) => Promise<unknown>) => {
  for (let start = 0; start < rows.length; start += 10) {
    const result = await Promise.allSettled(rows.slice(start, start + 10).map(work))
    if (result.some(item => item.status === 'rejected')) throw new Error('Calendar update incomplete')
  }
}
const removeUpcoming = async (config: Config, owner: string, row: Credential) => {
  try {
    const provider = await googleFor(config, owner, row)
    const events = await provider.list(row.calendar_id, syncStart(seoulDay()))
    await inGroups(planCalendarChanges([], events).remove, id => provider.remove(row.calendar_id, id))
    return false
  } catch { return true }
}

const redirect = (location: string, cookie?: string) => new Response(null, { status: 303, headers: {
  Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...(cookie ? { 'Set-Cookie': cookie } : {}),
} })
const stateCookie = (value: string, age: number) =>
  '__Host-next-role-calendar=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age

const callback = async (request: Request, db: SupabaseClient, config: Config) => {
  const url = new URL(request.url)
  const done = (outcome: string) => redirect(config.origin + '/settings?calendar=' + outcome, stateCookie('', 0))
  const validState = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
  const initial = validState.safeParse(url.searchParams.get('launch'))
  if (initial.success) {
    const { data, error } = await db.from('calendar_oauth_attempts').select('verifier')
      .eq('state_hash', fingerprint(initial.data)).gt('expires_at', new Date().toISOString()).maybeSingle()
    if (error || !data || typeof data.verifier !== 'string') return done('expired')
    return redirect(googleConsent(config, initial.data, data.verifier), stateCookie(fingerprint(initial.data), 600))
  }

  const state = validState.safeParse(url.searchParams.get('state'))
  const sameBrowser = state.success && (request.headers.get('cookie') ?? '').split(';').some(cookie =>
    cookie.trim() === '__Host-next-role-calendar=' + fingerprint(state.data))
  if (!state.success || !sameBrowser) return done('expired')
  const hash = fingerprint(state.data)
  const attempt = await db.from('calendar_oauth_attempts').select('owner_id')
    .eq('state_hash', hash).gt('expires_at', new Date().toISOString()).maybeSingle()
  if (attempt.error || !attempt.data) return done('expired')

  try {
    const owner = z.uuid().parse(attempt.data.owner_id)
    const result = await withLease(db, owner, async () => {
      const { data, error } = await db.from('calendar_oauth_attempts').delete()
        .eq('state_hash', hash).gt('expires_at', new Date().toISOString())
        .select('verifier').maybeSingle()
      if (error || !data) return 'expired'
      const code = url.searchParams.get('code')
      if (!code || code.length > 4096) return url.searchParams.has('error') ? 'canceled' : 'failed'
      const verifier = z.string().parse(data.verifier)
      const identity = await exchangeGoogleCode(config, code, verifier)
      const previous = await readCalendar(db, owner)
      const sameAccount = previous?.google_subject === identity.sub
      const provider = googleCalendar(identity.access)
      const existingCalendar = sameAccount && await provider.exists(previous.calendar_id)
      const calendar = existingCalendar ? previous.calendar_id : await provider.create()
      const cleanupFailed = previous && !sameAccount ? await removeUpcoming(config, owner, previous) : previous?.cleanup_failed ?? false
      const saved = await db.from('calendar_connections').upsert({
        owner_id: owner, google_subject: identity.sub, google_email: identity.email, calendar_id: calendar,
        encrypted_token: protectToken(identity.refresh, config.key, owner), last_synced_at: null, sync_failed: false, cleanup_failed: cleanupFailed,
      }, { onConflict: 'owner_id' })
      check(saved.error)
      return 'connected'
    })
    return done(result.locked ? 'busy' : result.result)
  } catch { return done('failed') }
}

export default {
  async fetch(request: Request) {
    const config = configuration()
    const origin = request.headers.get('origin')
    const allowed = !origin || origin === config?.origin || desktopOrigins.includes(origin)
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' })
    if (origin && allowed) {
      headers.set('Access-Control-Allow-Origin', origin)
      headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    }
    const json = (value: unknown, status = 200) => Response.json(value, { headers, status })
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed && config ? 204 : 403, headers })
    if (!config) return json({ error: 'unavailable' }, 503)
    if (!allowed) return json({ error: 'forbidden' }, 403)
    const db = createClient(config.database, config.serviceKey, clientOptions)
    if (request.method === 'GET' && new URL(request.url).origin === config.origin) return callback(request, db, config)
    if (request.method !== 'POST') return json({ error: 'method' }, 405)
    const auth = request.headers.get('authorization')
    if (!auth?.startsWith('Bearer ')) return json({ error: 'unauthenticated' }, 401)
    try {
      const actor = createClient(config.database, config.publicKey, { ...clientOptions, global: { headers: { Authorization: auth } } })
      const { data: user, error } = await actor.auth.getUser(auth.slice(7))
      if (error || !user.user) return json({ error: 'unauthenticated' }, 401)
      const { data: access, error: accessError } = await actor.rpc('application_access')
      if (accessError || access !== true) return json({ error: 'forbidden' }, 403)
      const owner = user.user.id
      const body = input.safeParse(await request.json().catch(() => null))
      if (!body.success) return json({ error: 'invalid' }, 400)

      if (body.data.action === 'status') return json({ connection: present(await readCalendar(db, owner)) })
      if (body.data.action === 'connect') {
        const state = randomBytes(32).toString('base64url')
        const attempt = await db.from('calendar_oauth_attempts').upsert({
          owner_id: owner, state_hash: fingerprint(state), verifier: randomBytes(32).toString('base64url'),
          expires_at: new Date(Date.now() + 600_000).toISOString(),
        }, { onConflict: 'owner_id' })
        check(attempt.error)
        return json({ url: config.callback + '?launch=' + state })
      }

      const action = body.data.action
      const result = await withLease(db, owner, async () => {
        const connection = await readCalendar(db, owner)
        if (action === 'disconnect') {
          check((await db.from('calendar_oauth_attempts').delete().eq('owner_id', owner)).error)
          const cleanupFailed = connection ? await removeUpcoming(config, owner, connection) : false
          check((await db.from('calendar_connections').delete().eq('owner_id', owner)).error)
          return { connection: null, cleanupFailed }
        }
        if (!connection) return { connection: null }
        const day = seoulDay()
        if (action === 'auto-sync' && connection.last_synced_at && seoulDay(new Date(connection.last_synced_at)) === day) {
          return { connection: present(connection) }
        }
        try {
          const [provider, desired] = await Promise.all([googleFor(config, owner, connection), upcoming(actor, day)])
          const existing = await provider.list(connection.calendar_id, syncStart(day))
          const changes = planCalendarChanges(desired, existing)
          await inGroups(changes.upsert, item => provider.write(connection.calendar_id, item.event, item.id))
          await inGroups(changes.remove, id => provider.remove(connection.calendar_id, id))
          connection.last_synced_at = new Date().toISOString()
          connection.sync_failed = false
        } catch { connection.sync_failed = true }
        check((await db.from('calendar_connections').update({
          last_synced_at: connection.last_synced_at, sync_failed: connection.sync_failed,
        }).eq('owner_id', owner)).error)
        return { connection: present(connection) }
      })
      return result.locked ? json({ error: 'busy' }, 409) : json(result.result)
    } catch { return json({ error: 'failed' }, 502) }
  },
}
