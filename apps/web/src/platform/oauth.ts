import type { Session, SupabaseClient, User } from '@supabase/supabase-js'
import { z } from 'zod'

export type GitHubMode = 'off' | 'link' | 'enabled'
export type LoginProvider = 'google' | 'github'

const FLOW_KEY = 'next-role-oauth-flow'
const externalAiDestination = z.string().max(4096).refine(value =>
  /^\/settings\/ai\/authorize\?|^\/applications\/import\?draft=[a-f0-9-]{36}$/i.test(value))
const flowSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('login'), provider: z.enum(['google', 'github']), flowId: z.string().nullable(), destination: externalAiDestination.optional() }),
  z.object({ kind: z.literal('link'), ownerId: z.uuid(), flowId: z.string().nullable() }),
])
type PendingFlow = z.infer<typeof flowSchema>
type StartFlow = Omit<Extract<PendingFlow, { kind: 'login' }>, 'flowId'> | Omit<Extract<PendingFlow, { kind: 'link' }>, 'flowId'>
type OAuthApi = Pick<SupabaseClient['auth'], 'signInWithOAuth' | 'exchangeCodeForSession' | 'getSession' | 'getUser' | 'signOut'> & {
  linkIdentity: SupabaseClient['auth']['signInWithOAuth']
}
type StorageApi = {
  getItem: (key: string) => string | null | Promise<string | null>
  setItem: (key: string, value: string) => void | Promise<void>
  removeItem: (key: string) => void | Promise<void>
}

export const gitHubMode = (value: unknown): GitHubMode => {
  if (value === undefined || value === '') return 'enabled'
  return value === 'link' || value === 'enabled' ? value : 'off'
}
export const hasGitHubIdentity = (user: User) => Boolean(user.identities?.some(({ provider }) => provider === 'github'))

export const startOAuth = async (auth: OAuthApi, storage: StorageApi, origin: string, flow: StartFlow, callback?: string) => {
  await storage.removeItem(FLOW_KEY)
  const options = { redirectTo: callback ?? new URL('/auth/callback', origin).href, skipBrowserRedirect: true }
  const { data, error } = flow.kind === 'link'
    ? await auth.linkIdentity({ provider: 'github', options })
    : await auth.signInWithOAuth({ provider: flow.provider, options })
  if (error || !data.url) throw new Error('OAuth could not start')
  const destination = new URL(data.url)
  if (destination.protocol !== 'https:' &&
      !(destination.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(destination.hostname))) {
    throw new Error('OAuth redirect is not supported')
  }
  await storage.setItem(FLOW_KEY, JSON.stringify({ ...flow, flowId: data.flowId ?? null }))
  return destination.href
}

const consumeFlow = async (storage: StorageApi): Promise<PendingFlow | null> => {
  const raw = await storage.getItem(FLOW_KEY)
  await storage.removeItem(FLOW_KEY)
  if (!raw) return null
  try {
    const parsed = flowSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

type CallbackResult = {
  session: Session | null
  destination: string
  status: 'signed-in' | 'linked' | 'link-failed' | 'login-failed'
}

const loginFailed: CallbackResult = { session: null, destination: '/applications', status: 'login-failed' }
const linkFailed = (session: Session): CallbackResult =>
  ({ session, destination: '/settings', status: 'link-failed' })

export const finishOAuth = async (auth: OAuthApi, storage: StorageApi, params: URLSearchParams): Promise<CallbackResult> => {
  const flow = await consumeFlow(storage)
  if (!flow) return loginFailed

  let previous: Session | null = null
  if (flow.kind === 'link') {
    const result = await auth.getSession()
    if (result.error || result.data.session?.user.id !== flow.ownerId) return loginFailed
    previous = result.data.session
  }

  const code = params.get('code')
  if (!code || params.has('error') || params.has('error_code')) {
    return previous ? linkFailed(previous) : loginFailed
  }

  const exchanged = await auth.exchangeCodeForSession(code, flow.flowId ? { flowId: flow.flowId } : undefined)
  const session = exchanged.data.session
  if (exchanged.error || !session) return previous ? linkFailed(previous) : loginFailed
  if (flow.kind === 'login') return { session, destination: flow.destination ?? '/applications', status: 'signed-in' }

  const rejectChangedAccount = async () => {
    await auth.signOut({ scope: 'local' })
    return loginFailed
  }
  if (session.user.id !== flow.ownerId) return rejectChangedAccount()

  // Validate the returned account using Auth, not the locally stored session metadata.
  const verified = await auth.getUser()
  if (verified.data.user && verified.data.user.id !== flow.ownerId) return rejectChangedAccount()
  if (verified.error || !verified.data.user || !hasGitHubIdentity(verified.data.user)) return linkFailed(session)
  return { session: { ...session, user: verified.data.user }, destination: '/settings', status: 'linked' }
}
