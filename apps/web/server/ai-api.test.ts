import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import oauth from '../api/ai-oauth'
import mcp from '../api/mcp'

vi.mock('./ai-event-webhook', { spy:true })
import { postWebhook } from './ai-event-webhook'

vi.mock('./public-image')
import { readPublicImage } from './public-image'

const origin = 'https://next-role.example'
const endpoint = origin + '/api/ai-oauth'
const resource = origin + '/api/mcp'
const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
const clientId = 'https://chatgpt.com/oauth/client.json'
const owner = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
const connection = 'df2981f5-c45b-4b3e-ada7-e6c27fd647a3'
const draft = '58f82149-1516-4801-bab1-a59ec4c4c451'
const verifier = 's'.repeat(43)
const challenge = createHash('sha256').update(verifier).digest('base64url')

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('links via PKCE, serves the three tools, and rejects consumed and revoked credentials', async () => {
  for (const [key, value] of Object.entries({
    NEXT_ROLE_MCP_ORIGIN: origin, NEXT_ROLE_MCP_CLIENT_ID: clientId, NEXT_ROLE_MCP_AUTO_ADD_ENABLED: 'false',
    NEXT_ROLE_MCP_REDIRECT_URL: redirect, NEXT_ROLE_MCP_SERVICE_KEY: 'service-key',
    NEXT_ROLE_MCP_EVENT_KEY: Buffer.alloc(32,2).toString('base64'), CRON_SECRET: 'synthetic-cron',
    VITE_SUPABASE_URL: 'https://db.example', VITE_SUPABASE_PUBLISHABLE_KEY: 'app-key',
  })) vi.stubEnv(key, value)
  vi.mocked(postWebhook).mockImplementation(async (_url,_subscription,_id,_secret,data) => JSON.stringify(data))
  vi.mocked(readPublicImage).mockResolvedValue({ bytes: Buffer.from([137,80,78,71,13,10,26,10]), mime: 'image/png' })
  let uploadedLogo: string | undefined
  let subscribed = false
  const credentials = new Map<string, { digest: string; connection_id: string; kind: string; challenge: string | null }>()
  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    if (url.href === clientId) return Response.json({
      client_id: clientId, redirect_uris: [redirect], token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
    })
    const route = url.pathname.split('/').at(-1)
    if (route === 'user') {
      expect(request.headers.get('authorization')).toBe('Bearer browser-session')
      return Response.json({ id: owner, aud: 'authenticated' })
    }
    if (route === 'application_access') return Response.json(true)
    expect(request.headers.get('apikey')).toBe('service-key')
    if (route === 'ai_connections') {
      if (request.method === 'POST') return new Response(null, { status: 201 })
      return Response.json({ id: connection })
    }
    if (route === 'ai_credentials') {
      if (request.method === 'POST') {
        for (const row of await request.json()) credentials.set(row.digest, row)
        return new Response(null, { status: 201 })
      }
      const digest = url.searchParams.get('digest')?.slice(3) ?? ''
      const entry = credentials.get(digest)
      if (request.method === 'DELETE') {
        if (!url.searchParams.has('digest')) return new Response(null, { status: 204 })
        credentials.delete(digest)
        return Response.json(entry ? { digest } : null)
      }
      return Response.json(entry ? {
        ...entry, ai_connections: { client_id: clientId }, expires_at: new Date(Date.now() + 60_000).toISOString(),
      } : null)
    }
    if (route === 'ai_deadline_subscriptions') {
      if (request.method === 'DELETE') {
        subscribed = false
        return new Response(null,{status:204})
      }
      return Response.json(null)
    }
    if (url.pathname.startsWith('/storage/v1/object/next-role-files/')) {
      expect(request.headers.get('content-type')).toBe('image/png')
      expect((await request.arrayBuffer()).byteLength).toBe(8)
      uploadedLogo = route
      return Response.json({ Key: 'next-role-files/' + owner + '/' + route })
    }
    const args = await request.json()
    if (route === 'ai_save_deadline_subscription') {
      expect(args.endpoint).toBe('https://webhook.example/deadline')
      subscribed = true
      return Response.json(null)
    }
    expect(args.connection).toBe(connection)
    if (route === 'ai_application_summaries') return Response.json([])
    if (route === 'ai_schedule') return Response.json({ events: [], truncated: false })
    if (route === 'ai_company_logo_owner') {
      expect(args.application).toBe(draft)
      return Response.json(owner)
    }
    if (route === 'ai_attach_company_logo') {
      expect(args).toMatchObject({ application: draft, blob_id: uploadedLogo, image_mime: 'image/png', image_size: 8 })
      return Response.json(true)
    }
    if (route === 'ai_add_discovered_application') {
      expect(args.discovered_fields).toEqual({
        company_name: '합성 회사', title: '프론트엔드 개발자',
        posting_url: 'https://example.com/careers?id=7', notes: 'React 주니어 공고',
      })
      return Response.json({ status: 'created', application_id: draft })
    }
    if (route === 'ai_save_draft') {
      expect(args.draft_fields).toEqual({ company_name: '합성 회사', title: '프론트엔드 개발자' })
      return Response.json(draft)
    }
    throw new Error('Unexpected route ' + route)
  }
  vi.stubGlobal('fetch', fetchMock)

  const approve = (decision: 'approve' | 'deny', callback = redirect, browserOrigin = origin) =>
    oauth.fetch(new Request(endpoint + '?' + new URLSearchParams({
      action: 'authorize', decision, client_id: clientId, response_type: 'code', redirect_uri: callback, resource,
      code_challenge: challenge, code_challenge_method: 'S256', state: 'opaque-state', scope: 'next-role:workspace',
    }), { method: 'POST', headers: { Origin: browserOrigin, Authorization: 'Bearer browser-session' } }))

  const exchange = (params: Record<string, string>) => oauth.fetch(new Request(endpoint + '?action=token', {
    method: 'POST', body: new URLSearchParams({ ...params, client_id: clientId, resource }),
  }))
  const message = (method: string, params: unknown, secret?: string) => mcp.fetch(new Request(resource, {
    method: 'POST', headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
      ...(secret ? { Authorization: 'Bearer ' + secret } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))
  const metadata = await oauth.fetch(new Request(endpoint + '?action=metadata'))
  expect(await metadata.json()).toMatchObject({
    issuer: origin, authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: true,
  })
  expect((await message('tools/list', {})).headers.get('www-authenticate')).toContain('oauth-protected-resource/api/mcp')
  expect((await approve('approve', 'https://other.example')).status).toBe(400)
  expect((await approve('approve', redirect, 'https://other.example')).status).toBe(403)
  const denial = await (await approve('deny')).json()
  expect(new URL(denial.redirect).searchParams.get('error')).toBe('access_denied')
  expect(credentials.size).toBe(0)

  const codeFromConsent = async () => {
    const response = await approve('approve')
    expect(response.status).toBe(200)
    const callback = new URL((await response.json()).redirect)
    expect(callback.searchParams.get('state')).toBe('opaque-state')
    expect(callback.searchParams.get('iss')).toBe(origin)
    return callback.searchParams.get('code') ?? ''
  }
  const grant = (code: string, codeVerifier = verifier) => exchange({
    code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: codeVerifier,
  })
  const failed = await codeFromConsent()
  expect((await grant(failed, 'n'.repeat(43))).status).toBe(400)
  expect((await grant(failed)).status).toBe(400)
  const code = await codeFromConsent()
  const issued = await grant(code)
  expect(issued.status).toBe(200)
  const tokens = await issued.json()
  expect(tokens).toMatchObject({ token_type: 'Bearer', scope: 'next-role:workspace' })
  expect(credentials.has(tokens.access_token)).toBe(false)
  expect((await grant(code)).status).toBe(400)
  expect((await message('tools/list', {}, 'browser-session')).status).toBe(401)

  const initialized = await message('initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'synthetic', version: '1' },
  }, tokens.access_token)
  expect(await initialized.json()).toMatchObject({ result: { serverInfo: { name: 'next-role' }, capabilities:{events:{}} } })
  const list = await (await message('tools/list', {}, tokens.access_token)).json()
  expect(list.result.tools.map(({ name }: { name: string }) => name))
    .toEqual(['search_applications', 'list_schedule', 'create_application_draft'])
  for (const [name, args, expected] of [
    ['search_applications', {}, { applications: [] }],
    ['list_schedule', { from: '2026-12-15', to: '2026-12-22' }, { events: [] }],
    ['create_application_draft', { company_name: '합성 회사', title: '프론트엔드 개발자' },
      { status: 'pending_review', review_url: origin + '/applications/import?draft=' + draft }],
  ]) {
    const called = await message('tools/call', { name, arguments: args }, tokens.access_token)
    expect(await called.json()).toMatchObject({ result: { structuredContent: expected } })
  }
  vi.stubEnv('NEXT_ROLE_MCP_AUTO_ADD_ENABLED','true')
  const automatic = await message('tools/call', {
    name: 'add_discovered_application', arguments: {
      company_name: '합성 회사', title: '프론트엔드 개발자',
      posting_url: 'https://example.com/careers?id=7&utm_source=synthetic#details', match_reason: 'React 주니어 공고',
      company_logo_url: 'https://example.com/company-logo.png',
    },
  }, tokens.access_token)
  expect(await automatic.json()).toMatchObject({
    result: { structuredContent: { status: 'created', logo_status: 'attached', url: origin + '/applications/' + draft } },
  })
  const events = await (await message('events/list',{},tokens.access_token)).json()
  expect(events.result.events[0].name).toBe('application.deadline_soon')
  const delivery = { mode:'webhook', url:'https://webhook.example/deadline' }
  const subscribedReply = await (await message('events/subscribe',{
    name:'application.deadline_soon',arguments:{},
    delivery:{...delivery,secret:'whsec_'+Buffer.alloc(32,3).toString('base64')},
  },tokens.access_token)).json()
  expect(subscribedReply.result.id).toMatch(/^sub_[a-f0-9]{64}$/)
  expect(subscribed).toBe(true)
  expect(postWebhook).toHaveBeenCalledOnce()
  await message('events/unsubscribe',{name:'application.deadline_soon',delivery},tokens.access_token)
  expect(subscribed).toBe(false)
  const rotate = () => exchange({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })
  expect((await rotate()).status).toBe(200)
  expect((await rotate()).status).toBe(400)
  credentials.clear()
  expect((await message('tools/list', {}, tokens.access_token)).status).toBe(401)
})
