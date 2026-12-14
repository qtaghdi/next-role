import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { providerEvents, managedEventQuery } from './calendar-events.js'

export const calendarScope = 'https://www.googleapis.com/auth/calendar.app.created'
const googleOrigin = 'https://www.googleapis.com/calendar/v3'
const oauthOrigin = 'https://accounts.google.com/o/oauth2/v2/auth'
const idSchema = z.object({ id: z.string().min(1) })
const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional(), scope: z.string().optional() })
export const fingerprint = (value: string) => createHash('sha256').update(value).digest('base64url')

export const protectToken = (token: string, key: Buffer, owner: string) => {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(owner))
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [nonce, cipher.getAuthTag(), data].map(part => part.toString('base64url')).join('.')
}
export const revealToken = (value: string, key: Buffer, owner: string) => {
  const [nonce, tag, data] = value.split('.').map(part => Buffer.from(part, 'base64url'))
  const cipher = createDecipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(owner))
  cipher.setAuthTag(tag)
  return Buffer.concat([cipher.update(data), cipher.final()]).toString('utf8')
}

type OAuthConfig = { clientId: string; secret: string; callback: string }
export const googleConsent = (config: OAuthConfig, state: string, verifier: string) => {
  const url = new URL(oauthOrigin)
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.callback, response_type: 'code',
    scope: 'openid email ' + calendarScope, state, code_challenge: fingerprint(verifier), code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent select_account',
  }).toString()
  return url.toString()
}

class GoogleError extends Error {
  constructor(readonly status: number) { super('Google Calendar request failed') }
}

const token = async (config: OAuthConfig, parameters: Record<string, string>) => {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ client_id: config.clientId, client_secret: config.secret, ...parameters }),
    signal: AbortSignal.timeout(7500),
  })
  if (!response.ok) throw new GoogleError(response.status)
  return tokenSchema.parse(await response.json())
}

export const exchangeGoogleCode = async (config: OAuthConfig, code: string, verifier: string) => {
  const result = await token(config, { grant_type: 'authorization_code', code, redirect_uri: config.callback, code_verifier: verifier })
  if (!result.refresh_token || !result.scope?.split(' ').includes(calendarScope)) throw new Error('Calendar consent incomplete')
  const identity = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + result.access_token }, signal: AbortSignal.timeout(7500),
  })
  if (!identity.ok) throw new GoogleError(identity.status)
  return {
    ...z.object({ sub: z.string().min(1), email: z.email(), email_verified: z.literal(true) }).parse(await identity.json()),
    refresh: result.refresh_token, access: result.access_token,
  }
}
export const refreshGoogle = async (config: OAuthConfig, refresh: string) =>
  (await token(config, { grant_type: 'refresh_token', refresh_token: refresh })).access_token

type CalendarEventInput = object
export const googleCalendar = (access: string) => {
  const request = async (path: string, method = 'GET', payload?: CalendarEventInput) => {
    const response = await fetch(googleOrigin + path, {
      method, headers: { Authorization: 'Bearer ' + access, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(7500),
    })
    if (!response.ok) throw new GoogleError(response.status)
    return response.status === 204 ? null : await response.json() as unknown
  }
  const path = (calendar: string) => '/calendars/' + encodeURIComponent(calendar) + '/events'
  return {
    create: async () => idSchema.parse(await request('/calendars', 'POST', { summary: 'Next Role', timeZone: 'Asia/Seoul' })).id,
    exists: async (calendar: string) => {
      try { await request('/calendars/' + encodeURIComponent(calendar)); return true }
      catch (error) {
        if (error instanceof GoogleError && [404, 410].includes(error.status)) return false
        throw error
      }
    },
    list: async (calendar: string, from: string) => {
      const query = managedEventQuery(from)
      const items: z.infer<typeof providerEvents>['items'] = []
      for (let page = 0; page < 12; page += 1) {
        const result = providerEvents.parse(await request(path(calendar) + '?' + query))
        items.push(...result.items)
        if (!result.nextPageToken) return items
        query.set('pageToken', result.nextPageToken)
      }
      throw new Error('Calendar list exceeded capacity')
    },
    write: async (calendar: string, body: CalendarEventInput, id?: string) => {
      await request(id ? path(calendar) + '/' + encodeURIComponent(id) : path(calendar), id ? 'PATCH' : 'POST', body)
    },
    remove: async (calendar: string, id: string) => {
      try { await request(path(calendar) + '/' + encodeURIComponent(id), 'DELETE') }
      catch (error) {
        if (!(error instanceof GoogleError) || ![404, 410].includes(error.status)) throw error
      }
    },
  }
}
