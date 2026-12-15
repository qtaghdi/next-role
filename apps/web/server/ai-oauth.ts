import { createHash } from 'node:crypto'
import OAuth from '@node-oauth/oauth2-server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { aiScope, type AiConfig } from './ai-config.js'

const credential = z.object({
  connection_id: z.uuid(),
  expires_at: z.iso.datetime({ offset: true }),
  challenge: z.string().nullable(),
  ai_connections: z.object({ client_id: z.string() }),
})
type Kind = 'code' | 'access' | 'refresh'

export const oauthServer = (config: AiConfig, db: SupabaseClient) => {
  const client = { id: config.clientId, redirectUris: [config.redirect], grants: ['authorization_code', 'refresh_token'] }
  const digest = (secret: string) => createHash('sha256')
    .update(JSON.stringify([config.resource, config.clientId, secret])).digest('hex')
  const read = async (secret: string, kind: Kind) => {
    const { data, error } = await db.from('ai_credentials')
      .select('connection_id,expires_at,challenge,ai_connections!inner(client_id)')
      .eq('digest', digest(secret)).eq('kind', kind).eq('ai_connections.client_id', client.id)
      .gt('expires_at', new Date().toISOString()).maybeSingle()
    if (error) throw new Error('Credential lookup failed')
    const row = data && credential.parse(data)
    return row && {
      user: { connection: row.connection_id }, expiresAt: new Date(row.expires_at),
      challenge: row.challenge ?? undefined, client, scope: [aiScope],
    }
  }
  const remove = async (secret: string, kind: Kind) => {
    const { data, error } = await db.from('ai_credentials').delete().eq('digest', digest(secret))
      .eq('kind', kind).gt('expires_at', new Date().toISOString()).select('digest').maybeSingle()
    if (error) throw new Error('Credential removal failed')
    return Boolean(data)
  }
  const row = (secret: string, kind: Kind, expiry: Date, connection: unknown, challenge?: string) => ({
    digest: digest(secret), kind, expires_at: expiry.toISOString(), connection_id: z.uuid().parse(connection),
    challenge: challenge ?? null,
  })
  const save = async (rows: ReturnType<typeof row>[]) => {
    const { error } = await db.from('ai_credentials').insert(rows)
    if (error) throw new Error('Credential save failed')
  }
  const model: OAuth.AuthorizationCodeModel & OAuth.RefreshTokenModel = {
    getClient: async (id) => id === client.id ? client : null,
    validateRedirectUri: async (uri) => uri === config.redirect,
    validateScope: async (_user, _client, scopes) => !scopes?.length ||
      scopes.length === 1 && scopes[0] === aiScope ? [aiScope] : false,
    verifyScope: async (token, scopes) => scopes.every(scope => token.scope?.includes(scope)),
    async getAuthorizationCode(code) {
      const item = await read(code, 'code')
      return item && {
        authorizationCode: code, codeChallenge: item.challenge,
        codeChallengeMethod: 'S256', redirectUri: config.redirect, ...item,
      }
    },
    async saveAuthorizationCode(code, client, user) {
      await save([row(code.authorizationCode, 'code', code.expiresAt, user.connection, code.codeChallenge)])
      return { ...code, client, user }
    },
    revokeAuthorizationCode: (code) => remove(code.authorizationCode, 'code'),
    async getAccessToken(token) {
      const item = await read(token, 'access')
      return item && { ...item, accessToken: token, accessTokenExpiresAt: item.expiresAt }
    },
    async getRefreshToken(token) {
      const item = await read(token, 'refresh')
      return item && { ...item, refreshToken: token, refreshTokenExpiresAt: item.expiresAt }
    },
    revokeToken: (token) => remove(token.refreshToken, 'refresh'),
    async saveToken(token, client, user) {
      const accessToken = z.string().parse(token.accessToken)
      const expiry = z.date().parse(token.accessTokenExpiresAt)
      const rows = [row(accessToken, 'access', expiry, user.connection)]
      if (token.refreshToken && token.refreshTokenExpiresAt) {
        rows.push(row(token.refreshToken, 'refresh', token.refreshTokenExpiresAt, user.connection))
      }
      await save(rows)
      return { ...token, accessToken, client, user }
    },
  }
  return new OAuth({
    model, requirePKCE: true, allowEmptyState: true, accessTokenLifetime: 900,
    refreshTokenLifetime: 14 * 86_400, alwaysIssueNewRefreshToken: true,
    requireClientAuthentication: { authorization_code: false, refresh_token: false },
  })
}
