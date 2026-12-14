import { afterEach, expect, it, vi } from 'vitest'
import handler from '../api/google-calendar'
import { calendarScope, protectToken, revealToken } from './google-calendar'

const owner = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
const app = 'https://calendar.example'
const endpoint = app + '/api/google-calendar'
const key = Buffer.alloc(32, 7)
const respond = (value: unknown) => Response.json(value)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('switches the calendar account with one-time browser consent without changing the app identity', async () => {
  for (const [name, value] of Object.entries({
    CALENDAR_APP_ORIGIN: app, CALENDAR_GOOGLE_CLIENT_ID: 'synthetic', CALENDAR_GOOGLE_CLIENT_SECRET: 'synthetic',
    CALENDAR_TOKEN_KEY: key.toString('base64'), VITE_SUPABASE_URL: 'https://db.example',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'app-key', CALENDAR_SUPABASE_SERVICE_KEY: 'server-key',
  })) vi.stubEnv(name, value)
  let attempt: Record<string, unknown> | null = null
  let connection: Record<string, unknown> = {
    owner_id: owner, google_subject: 'previous', google_email: 'first@example.com', calendar_id: 'old-calendar',
    encrypted_token: protectToken('old-refresh', key, owner), last_synced_at: null, sync_failed: false, cleanup_failed: false,
  }
  const removals: string[] = []
  let exchangeCount = 0
  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const { pathname: path } = url
    const method = request.method
    if (url.hostname === 'db.example') {
      if (path.endsWith('/auth/v1/user')) return respond({ id: owner, aud: 'authenticated' })
      if (path.endsWith('/application_access')) return respond(true)
      expect(request.headers.get('apikey')).toBe('server-key')
      if (path.endsWith('/acquire_calendar_sync_lease')) return respond(true)
      if (path.endsWith('/calendar_sync_leases')) return new Response(null, { status: 204 })
      if (path.endsWith('/calendar_oauth_attempts')) {
        if (method === 'POST') {
          attempt = await request.json()
          return new Response(null, { status: 201 })
        }
        const current = url.searchParams.get('state_hash') === 'eq.' + attempt?.state_hash ? attempt : null
        if (method === 'DELETE') attempt = null
        return respond(current)
      }
      if (path.endsWith('/calendar_connections')) {
        if (method === 'POST') {
          connection = await request.json()
          return new Response(null, { status: 201 })
        }
        return respond(connection)
      }
    }
    if (url.hostname === 'oauth2.googleapis.com') {
      const form = new URLSearchParams(await request.text())
      if (form.get('grant_type') === 'refresh_token') {
        expect(form.get('refresh_token')).toBe('old-refresh')
        return respond({ access_token: 'old-access' })
      }
      exchangeCount += 1
      expect(form.get('code_verifier')).toBeTruthy()
      return respond({ access_token: 'new-access', refresh_token: 'new-refresh', scope: calendarScope })
    }
    if (url.hostname === 'openidconnect.googleapis.com') return respond({ sub: 'new', email: 'second@example.com', email_verified: true })
    if (path.endsWith('/calendars') && method === 'POST') return respond({ id: 'new-calendar' })
    if (path.endsWith('/old-calendar/events') && method === 'GET') return respond({
      items: [{ id: 'managed', extendedProperties: { private: { app: 'next-role-v1', source: 'synthetic' } } }, { id: 'manual' }],
    })
    if (method === 'DELETE' && path.includes('/old-calendar/events/')) {
      removals.push(path.split('/').at(-1) ?? '')
      return new Response(null, { status: 204 })
    }
    throw new Error('Unexpected synthetic route: ' + path)
  }
  vi.stubGlobal('fetch', fetchMock)

  const post = (action: string, auth?: string, origin = app) => handler.fetch(new Request(endpoint, {
    method: 'POST', headers: { Origin: origin, ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
    body: JSON.stringify({ action }),
  }))
  expect((await post('status')).status).toBe(401)
  expect((await post('status', 'owner-session', 'https://unrelated.example')).status).toBe(403)

  const { url } = await (await post('connect', 'owner-session')).json()
  const launch = await handler.fetch(new Request(url))
  expect(launch.status).toBe(303)
  const state = new URL(launch.headers.get('location') ?? '').searchParams.get('state')
  const cookie = launch.headers.get('set-cookie')?.split(';')[0] ?? ''
  const returnUrl = endpoint + '?state=' + state + '&code=synthetic'
  const getOutcome = async (withCookie: boolean) => (await handler.fetch(
    new Request(returnUrl, { headers: withCookie ? { cookie } : {} }),
  )).headers.get('location')
  expect(await getOutcome(false)).toBe(app + '/settings?calendar=expired')
  expect(connection.google_subject).toBe('previous')
  expect(await getOutcome(true)).toBe(app + '/settings?calendar=connected')
  expect(await getOutcome(true)).toBe(app + '/settings?calendar=expired')
  expect(exchangeCount).toBe(1)
  expect(connection).toMatchObject({ owner_id: owner, google_subject: 'new', calendar_id: 'new-calendar', cleanup_failed: false })
  expect(revealToken(String(connection.encrypted_token), key, owner)).toBe('new-refresh')
  expect(removals).toEqual(['managed'])
  const status = await (await post('status', 'owner-session')).json()
  expect(status).toEqual({ connection: { email: 'second@example.com', syncedAt: null, syncFailed: false, cleanupFailed: false } })
})

it('skips a second automatic sync on the same Seoul day but allows a manual sync', async () => {
  for (const [name,value] of Object.entries({
    CALENDAR_APP_ORIGIN: app, CALENDAR_GOOGLE_CLIENT_ID: 'synthetic', CALENDAR_GOOGLE_CLIENT_SECRET: 'synthetic',
    CALENDAR_TOKEN_KEY: key.toString('base64'), VITE_SUPABASE_URL: 'https://db.example',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'app-key', CALENDAR_SUPABASE_SERVICE_KEY: 'server-key',
  })) vi.stubEnv(name,value)

  let syncTime: string | null = null
  let googleRequests = 0
  vi.stubGlobal('fetch',async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input,init)
    const url = new URL(request.url)
    const path = url.pathname
    if (path.endsWith('/auth/v1/user')) return respond({id:owner,aud:'authenticated'})
    if (path.endsWith('/application_access') || path.endsWith('/acquire_calendar_sync_lease')) return respond(true)
    if (path.endsWith('/calendar_sync_leases')) return new Response(null,{status:204})
    if (path.endsWith('/workspace_schedule')) return respond({events:[]})
    if (path.endsWith('/calendar_connections')) {
      if (request.method === 'PATCH') {
        const update = await request.json()
        syncTime = update.last_synced_at
        return new Response(null,{status:204})
      }
      return respond({
        google_subject:'synthetic',google_email:'first@example.com',calendar_id:'synthetic-calendar',
        encrypted_token:protectToken('synthetic-refresh',key,owner),last_synced_at:syncTime,sync_failed:false,cleanup_failed:false,
      })
    }
    if (url.hostname === 'oauth2.googleapis.com') {
      googleRequests++
      return respond({access_token:'synthetic-access'})
    }
    if (path.endsWith('/synthetic-calendar/events')) return respond({items:[]})
    throw new Error('Unexpected synthetic route: ' + path)
  })
  const post = (action: string) => handler.fetch(new Request(endpoint,{
    method:'POST',headers:{Authorization:'Bearer owner-session'},body:JSON.stringify({action}),
  }))
  try {
    vi.setSystemTime(new Date('2026-12-14T14:59:00Z'))
    expect((await (await post('auto-sync')).json()).connection.syncedAt).toBe('2026-12-14T14:59:00.000Z')
    expect(googleRequests).toBe(1)
    expect((await post('auto-sync')).ok).toBe(true)
    expect(googleRequests).toBe(1)
    expect((await post('sync')).ok).toBe(true)
    expect(googleRequests).toBe(2)
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
    expect((await (await post('auto-sync')).json()).connection.syncedAt).toBe('2026-12-14T15:00:00.000Z')
    expect(googleRequests).toBe(3)
  } finally { vi.useRealTimers() }
})
