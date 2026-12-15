import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'

export const chatGptMetadata = 'https://chatgpt.com/oauth/client.json'
export const chatGptRedirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
const clientId = z.union([z.literal(chatGptMetadata), z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)])
const settings = z.object({
  NEXT_ROLE_MCP_ORIGIN: z.url({ protocol: /^https$/ }),
  NEXT_ROLE_MCP_CLIENT_ID: clientId.default(chatGptMetadata),
  NEXT_ROLE_MCP_REDIRECT_URL: z.url({ protocol: /^https$/ }).default(chatGptRedirect),
  NEXT_ROLE_MCP_SERVICE_KEY: z.string().min(1),
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
})

export const aiConfiguration = () => {
  const parsed = settings.safeParse({
    ...process.env,
    NEXT_ROLE_MCP_SERVICE_KEY: process.env.NEXT_ROLE_MCP_SERVICE_KEY || process.env.CALENDAR_SUPABASE_SERVICE_KEY,
  })
  if (!parsed.success) return null
  const env = parsed.data
  const origin = new URL(env.NEXT_ROLE_MCP_ORIGIN)
  const redirect = new URL(env.NEXT_ROLE_MCP_REDIRECT_URL)
  if (origin.href !== origin.origin + '/' || redirect.username || redirect.password || redirect.hash ||
    env.NEXT_ROLE_MCP_CLIENT_ID === chatGptMetadata && redirect.href !== chatGptRedirect) return null
  return {
    origin: origin.origin,
    resource: origin.origin + '/api/mcp',
    clientId: env.NEXT_ROLE_MCP_CLIENT_ID,
    redirect: redirect.href,
    database: env.VITE_SUPABASE_URL,
    publicKey: env.VITE_SUPABASE_PUBLISHABLE_KEY,
    serviceKey: env.NEXT_ROLE_MCP_SERVICE_KEY,
  }
}
export type AiConfig = NonNullable<ReturnType<typeof aiConfiguration>>
export const aiCredential = /^[a-f0-9]{64}$/
export const aiScope = 'next-role:workspace'
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

export const aiDatabase = (config: AiConfig) => createClient(config.database, config.serviceKey, { auth })

export const workspaceOwner = async (config: AiConfig, token: string) => {
  const client = createClient(config.database, config.publicKey, {
    auth, global: { headers: { Authorization: 'Bearer ' + token } },
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) return null
  const access = await client.rpc('application_access')
  return !access.error && access.data === true ? data.user.id : null
}

export const readLimitedBody = async (request: Request | Response, limit = 16_384) => {
  const reader = request.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let size = 0
  let body = ''
  for (;;) {
    const next = await reader.read()
    if (next.done) return body + decoder.decode()
    size += next.value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    body += decoder.decode(next.value, { stream: true })
  }
}

export const aiJson = (value: unknown, status = 200, headers?: HeadersInit) => {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('Cache-Control', 'no-store')
  return Response.json(value, { status, headers: responseHeaders })
}
