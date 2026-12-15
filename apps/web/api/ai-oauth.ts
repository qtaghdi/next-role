import OAuth from '@node-oauth/oauth2-server'
import { z } from 'zod'
import { aiConfiguration, aiCredential, aiDatabase, aiJson, aiScope, chatGptMetadata, readLimitedBody, workspaceOwner, type AiConfig } from '../server/ai-config.js'
import { oauthServer } from '../server/ai-oauth.js'

const authRequest = z.object({
  client_id: z.string(), redirect_uri: z.string(), resource: z.string(),
  response_type: z.literal('code'), code_challenge_method: z.literal('S256'),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  state: z.string().max(512).optional(), scope: z.literal(aiScope).optional(),
})
const metadata = (config: AiConfig) => ({
  issuer: config.origin,
  authorization_response_iss_parameter_supported: true,
  ...(config.clientId === chatGptMetadata ? { client_id_metadata_document_supported: true } : {}),
  authorization_endpoint: config.origin + '/settings/ai/authorize',
  token_endpoint: config.origin + '/api/ai-oauth?action=token',
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: [aiScope],
})

const clientMetadata = z.object({
  client_id: z.literal(chatGptMetadata),
  redirect_uris: z.array(z.string()),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
  token_endpoint_auth_method: z.string().optional(),
})

const verifyClientMetadata = async (config: AiConfig) => {
  if (config.clientId !== chatGptMetadata) return true
  // The exact metadata URL is fixed before any network request.
  const response = await fetch(chatGptMetadata, { redirect: 'error', signal: AbortSignal.timeout(5000) })
  if (!response.ok) return false
  const body = await readLimitedBody(response)
  const client = body && clientMetadata.safeParse(JSON.parse(body))
  if (!client || !client.success) return false
  const methods = client.data.token_endpoint_auth_methods_supported ?? [client.data.token_endpoint_auth_method]
  return client.data.redirect_uris.includes(config.redirect) && methods.includes('none')
}

const approve = async (request: Request, config: AiConfig) => {
  if (request.headers.get('origin') !== config.origin) return aiJson({ error: 'forbidden' }, 403)
  const auth = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)
  if (!auth) return aiJson({ error: 'unauthenticated' }, 401)
  const query = new URL(request.url).searchParams
  if (new Set(query.keys()).size !== [...query].length) return aiJson({ error: 'invalid_request' }, 400)
  const parsed = authRequest.safeParse(Object.fromEntries(query))
  if (!parsed.success || parsed.data.client_id !== config.clientId ||
    parsed.data.redirect_uri !== config.redirect || parsed.data.resource !== config.resource) {
    return aiJson({ error: 'invalid_request' }, 400)
  }
  const owner = await workspaceOwner(config, auth[1])
  if (!owner) return aiJson({ error: 'forbidden' }, 403)
  const callback = new URL(config.redirect)
  callback.searchParams.set('iss', config.origin)
  const { state } = parsed.data
  if (state !== undefined) callback.searchParams.set('state', state)
  if (query.get('decision') === 'deny') {
    callback.searchParams.set('error', 'access_denied')
    return aiJson({ redirect: callback.href })
  }
  if (query.get('decision') !== 'approve') return aiJson({ error: 'invalid_request' }, 400)
  if (!await verifyClientMetadata(config)) return aiJson({ error: 'invalid_client_metadata' }, 503)
  const db = aiDatabase(config)
  // A different registered client needs a fresh connection after revocation.
  const saved = await db.from('ai_connections').upsert(
    { owner_id: owner, client_id: config.clientId }, { onConflict: 'owner_id', ignoreDuplicates: true },
  )
  const connection = await db.from('ai_connections').select('id').eq('owner_id', owner)
    .eq('client_id', config.clientId).maybeSingle()
  if (saved.error || connection.error || !connection.data) return aiJson({ error: 'server_error' }, 503)
  const connectionId = z.uuid().parse(connection.data.id)
  const cleaned = await db.from('ai_credentials').delete().eq('connection_id', connectionId)
    .lte('expires_at', new Date().toISOString())
  if (cleaned.error) return aiJson({ error: 'server_error' }, 503)
  const response = new OAuth.Response()
  const code = await oauthServer(config, db).authorize(new OAuth.Request({
    method: 'GET', headers: {}, query: { ...parsed.data, scope: aiScope }, body: {},
  }), response, { authenticateHandler: { handle: () => ({ connection: connectionId }) } })
  callback.searchParams.set('code', code.authorizationCode)
  return aiJson({ redirect: callback.href })
}

const exchange = async (request: Request, config: AiConfig) => {
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') {
    return aiJson({ error: 'invalid_request' }, 400)
  }
  const raw = await readLimitedBody(request)
  if (raw === null) return aiJson({ error: 'invalid_request' }, 413)
  const params = new URLSearchParams(raw)
  if (new Set(params.keys()).size !== [...params].length) return aiJson({ error: 'invalid_request' }, 400)
  const resource = params.get('resource')
  const grant = params.get('grant_type')
  if (resource !== config.resource && (resource !== null || grant === 'authorization_code')) {
    return aiJson({ error: 'invalid_target' }, 400)
  }
  const secret = params.get(grant === 'authorization_code' ? 'code' : 'refresh_token')
  if (!secret || !aiCredential.test(secret)) return aiJson({ error: 'invalid_grant' }, 400)
  if (params.get('client_id') !== config.clientId) return aiJson({ error: 'invalid_client' }, 400)
  if (params.has('scope') && params.get('scope') !== aiScope) return aiJson({ error: 'invalid_scope' }, 400)
  const response = new OAuth.Response()
  await oauthServer(config, aiDatabase(config)).token(new OAuth.Request({
    method: 'POST', headers: { 'content-type': contentType, 'content-length': String(Buffer.byteLength(raw)) }, query: {}, body: Object.fromEntries(params),
  }), response)
  return aiJson(response.body, response.status)
}

export default {
  async fetch(request: Request) {
    const config = aiConfiguration()
    const url = new URL(request.url)
    if (!config || url.origin !== config.origin) return aiJson({ error: 'unavailable' }, 503)
    const action = url.searchParams.get('action')
    if (request.method === 'GET' && action === 'metadata') return aiJson(metadata(config))
    if (request.method !== 'POST') return aiJson({ error: 'method_not_allowed' }, 405)
    try {
      if (action === 'authorize') return await approve(request, config)
      if (action === 'token') return await exchange(request, config)
      return aiJson({ error: 'not_found' }, 404)
    } catch (error) {
      return error instanceof OAuth.OAuthError && error.code < 500
        ? aiJson({ error: error.name }, error.code)
        : aiJson({ error: 'server_error' }, 503)
    }
  },
}
