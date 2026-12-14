import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { desktop } from './desktop'

const calendarOrigin = (() => {
  try {
    const url = new URL(import.meta.env.VITE_CALENDAR_APP_ORIGIN ?? '')
    const local = import.meta.env.DEV && !desktop && url.protocol === 'http:' && url.hostname === '127.0.0.1'
    return !url.username && !url.password && (url.protocol === 'https:' || local) && (desktop || url.origin === window.location.origin)
      ? url.origin : null
  } catch { return null }
})()

const endpoint = calendarOrigin ? calendarOrigin + '/api/google-calendar' : null
export const calendarAvailable = Boolean(endpoint)

const response = z.object({
  connection: z.object({ email: z.email(), syncedAt: z.string().nullable(), syncFailed: z.boolean(), cleanupFailed: z.boolean() }).nullable().optional(),
  cleanupFailed: z.boolean().optional(),
  url: z.string().optional(),
})
type CalendarAction = 'status' | 'connect' | 'sync' | 'disconnect'

export const calendarRequest = async (client: SupabaseClient, action: CalendarAction) => {
  if (!endpoint) throw new Error('Calendar unavailable')
  const { data, error } = await client.auth.getSession()
  if (error || !data.session) throw new Error('Calendar session unavailable')
  const result = await fetch(endpoint, {
    method: 'POST', headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }), signal: AbortSignal.timeout(35_000),
  })
  if (!result.ok) throw new Error('Calendar request failed')
  const parsed = response.parse(await result.json())
  if (action === 'connect' && (!parsed.url || !parsed.url.startsWith(endpoint + '?launch='))) throw new Error('Calendar redirect unavailable')
  return parsed
}

type Queue = { running: boolean; again: boolean; timer?: number; listeners: Set<() => void> }
const queues = new WeakMap<SupabaseClient, Queue>()
const getQueue = (client: SupabaseClient) => {
  const existing = queues.get(client)
  if (existing) return existing
  const next: Queue = { running: false, again: false, listeners: new Set() }
  queues.set(client, next)
  return next
}
export const subscribeCalendarSync = (client: SupabaseClient, listener: () => void) => {
  const queue = getQueue(client)
  queue.listeners.add(listener)
  return () => { queue.listeners.delete(listener) }
}

export const requestCalendarSync = (client: SupabaseClient) => {
  if (!calendarAvailable) return
  const queue = getQueue(client)
  queue.again = true
  if (queue.running || queue.timer !== undefined) return
  queue.timer = window.setTimeout(() => {
    queue.timer = undefined
    const sync = async () => {
      queue.running = true
      queue.again = false
      try { await calendarRequest(client, 'sync') }
      catch { /* Keep app saves independent of the calendar provider. The settings page can retry. */ }
      finally {
        queue.running = false
        for (const listener of queue.listeners) listener()
        if (queue.again) requestCalendarSync(client)
      }
    }
    void sync()
  }, 350)
}
