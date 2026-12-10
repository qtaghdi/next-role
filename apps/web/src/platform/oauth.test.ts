import type { Session, User } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { finishOAuth, gitHubMode, startOAuth } from './oauth'

type Auth = Parameters<typeof startOAuth>[0]
const ownerId = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
const otherId = 'df2981f5-c45b-4b3e-ada7-e6c27fd647a3'

const fixture = () => {
  const entries = new Map<string, string>()
  const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key) }
  const user: User = { id: ownerId, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-12-10T00:00:00Z' }
  const githubUser: User = {
    ...user, identities: [{ id: 'synthetic', user_id: ownerId, identity_id: 'synthetic', provider: 'github' }],
  }
  const session: Session = { user, access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, token_type: 'bearer' }
  const auth = {
    signInWithOAuth: vi.fn<Auth['signInWithOAuth']>().mockResolvedValue({
      data: { provider: 'google', url: 'https://auth.example/authorize', flowId: 'signin-flow' }, error: null,
    }),
    linkIdentity: vi.fn<Auth['linkIdentity']>().mockResolvedValue({
      data: { provider: 'github', url: 'https://auth.example/link', flowId: 'link-flow' }, error: null,
    }),
    getSession: vi.fn<Auth['getSession']>().mockResolvedValue({ data: { session }, error: null }),
    exchangeCodeForSession: vi.fn<Auth['exchangeCodeForSession']>().mockResolvedValue({ data: { session, user }, error: null }),
    getUser: vi.fn<Auth['getUser']>().mockResolvedValue({ data: { user: githubUser }, error: null }),
    signOut: vi.fn<Auth['signOut']>().mockResolvedValue({ error: null }),
  }
  return { auth, storage, user, session, startLink: () => startOAuth(auth, storage, 'https://app.example', { kind: 'link', ownerId }) }
}

describe('staged GitHub authentication', () => {
  it('shows both providers by default and supports explicit rollout overrides', () => {
    expect(gitHubMode(undefined)).toBe('enabled')
    expect(gitHubMode('')).toBe('enabled')
    expect(gitHubMode('off')).toBe('off')
    expect(gitHubMode('true')).toBe('off')
    expect(gitHubMode('link')).toBe('link')
    expect(gitHubMode('enabled')).toBe('enabled')
  })
  it('links via the SDK and confirms the same user and the authenticated GitHub identity', async () => {
    const { auth, storage, startLink } = fixture()
    expect(await startLink()).toBe('https://auth.example/link')
    expect(auth.linkIdentity).toHaveBeenCalledWith({ provider: 'github', options: {
      redirectTo: 'https://app.example/auth/callback', skipBrowserRedirect: true,
    } })
    const params = new URLSearchParams('code=synthetic')
    await expect(finishOAuth(auth, storage, params)).resolves.toMatchObject({ status: 'linked', destination: '/settings' })
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('synthetic', { flowId: 'link-flow' })
    await expect(finishOAuth(auth, storage, params)).resolves.toMatchObject({ status: 'login-failed' })
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1)
  })
  it('preserves the original session on cancellation or unverified provider', async () => {
    const { auth, storage, user, session, startLink } = fixture()
    await startLink()
    await expect(finishOAuth(auth, storage, new URLSearchParams('error=access_denied'))).resolves.toEqual({
      session, destination: '/settings', status: 'link-failed',
    })
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
    await startLink()
    auth.getUser.mockResolvedValue({ data: { user }, error: null })
    await expect(finishOAuth(auth, storage, new URLSearchParams('code=synthetic'))).resolves.toMatchObject({ status: 'link-failed', session })
  })
  it('rejects a changed owner and does not restore that user into the app', async () => {
    const { auth, storage, user, session, startLink } = fixture()
    await startLink()
    const other = { ...user, id: otherId }
    auth.exchangeCodeForSession.mockResolvedValue({ data: { user: other, session: { ...session, user: other } }, error: null })
    await expect(finishOAuth(auth, storage, new URLSearchParams('code=synthetic'))).resolves.toMatchObject({
      session: null, status: 'login-failed',
    })
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
  it('does not exchange a link if the currently signed-in account changed', async () => {
    const { auth, storage, user, session, startLink } = fixture()
    await startLink()
    auth.getSession.mockResolvedValue({ data: { session: { ...session, user: { ...user, id: otherId } } }, error: null })
    await expect(finishOAuth(auth, storage, new URLSearchParams('code=synthetic'))).resolves.toMatchObject({ status: 'login-failed' })
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
  })
  it('signs in with GitHub without attempting to create a link', async () => {
    const { auth, storage, session } = fixture()
    auth.signInWithOAuth.mockResolvedValue({ data: { provider: 'github', url: 'https://auth.example/authorize' }, error: null })
    await startOAuth(auth, storage, 'https://app.example', { kind: 'login', provider: 'github' })
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({ provider: 'github', options: {
      redirectTo: 'https://app.example/auth/callback', skipBrowserRedirect: true,
    } })
    expect(auth.linkIdentity).not.toHaveBeenCalled()
    await expect(finishOAuth(auth, storage, new URLSearchParams('code=synthetic'))).resolves.toEqual({
      session, destination: '/applications', status: 'signed-in',
    })
  })
})
