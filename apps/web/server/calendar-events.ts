import { createHash } from 'node:crypto'
import { z } from 'zod'
import { kinds } from '../src/features/workspace/stage-kinds.js'

const timezone = 'Asia/Seoul'
const marker = 'next-role-v1'
const nullable = z.string().nullable()
const sourceSchema = z.object({
  event_id: z.uuid(), company_name: z.string(), kind: z.enum(['deadline', ...Object.keys(kinds) as (keyof typeof kinds)[]]),
  label: nullable, event_on: z.iso.date(), starts_at: nullable, ends_at: nullable,
})

export const scheduleSchema = z.object({ events: z.array(sourceSchema) })
type Source = z.infer<typeof sourceSchema>
type DateValue = { date: string } | { dateTime: string; timeZone: string }
type CalendarEvent = {
  summary: string; start: DateValue; end: DateValue
  reminders: { useDefault: false; overrides: { method: 'popup'; minutes: number }[] }
  extendedProperties: { private: { app: string; source: string; fingerprint: string } }
}
export const providerEvents = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(z.object({
    id: z.string(), extendedProperties: z.object({
      private: z.object({ app: z.string().optional(), source: z.string().optional(), fingerprint: z.string().optional() }).optional(),
    }).optional(),
  })).default([]),
})
type ProviderEvent = z.infer<typeof providerEvents>['items'][number]

export const addDays = (day: string, count: number) => {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

export const seoulDay = (instant = new Date()) =>
  new Date(instant.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)

export const calendarEvent = (source: Source): CalendarEvent => {
  const { starts_at: start, ends_at: end, event_on: day, kind } = source
  const dateTime = (value: string): DateValue => ({ dateTime: new Date(value).toISOString(), timeZone: timezone })
  const minutes = !start ? [900] : kind === 'deadline' ? [1440] : [1440, 60]
  const payload = {
    summary: `${source.company_name} · ${kind === 'deadline' ? '공고 마감' : source.label || kinds[kind]}`,
    start: start ? dateTime(start) : { date: day },
    end: start ? dateTime(end && Date.parse(end) > Date.parse(start)
      ? end : new Date(Date.parse(start) + (kind === 'deadline' ? 1 : 30) * 60_000).toISOString()) : { date: addDays(day, 1) },
    reminders: { useDefault: false as const, overrides: minutes.map(value => ({ method: 'popup' as const, minutes: value })) },
  }
  return { ...payload, extendedProperties: { private: {
    app: marker, source: source.event_id, fingerprint: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
  } } }
}

export const managedEventQuery = (from: string) => new URLSearchParams({
  privateExtendedProperty: 'app=' + marker, timeMin: from, maxResults: '250', showDeleted: 'false',
})

export const planCalendarChanges = (desired: CalendarEvent[], existing: ProviderEvent[]) => {
  const current = new Map<string, ProviderEvent>()
  const remove: string[] = []
  for (const event of existing) {
    const metadata = event.extendedProperties?.private
    if (metadata?.app !== marker || !metadata.source) continue
    if (current.has(metadata.source)) remove.push(event.id)
    else current.set(metadata.source, event)
  }
  const upsert = desired.flatMap(event => {
    const { source, fingerprint } = event.extendedProperties.private
    const remote = current.get(source)
    current.delete(source)
    return remote?.extendedProperties?.private?.fingerprint === fingerprint ? [] : [{ id: remote?.id, event }]
  })
  return { upsert, remove: [...remove, ...Array.from(current.values(), event => event.id)] }
}
