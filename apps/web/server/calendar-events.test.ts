import { describe, expect, it } from 'vitest'
import { calendarEvent, planCalendarChanges, seoulDay } from './calendar-events'
import { calendarScope, googleConsent, protectToken, revealToken } from './google-calendar'

const source = {
  event_id: '58f82149-1516-4801-bab1-a59ec4c4c451', company_name: '합성회사',
  kind: 'deadline' as const, label: null, event_on: '2026-12-31', starts_at: null, ends_at: null,
}
const googleEvent = (id: string, event = calendarEvent(source)) => ({ id, extendedProperties: event.extendedProperties })

describe('Google calendar projection', () => {
  it('keeps all-day deadlines in Seoul with an exclusive end and a prior 09:00 reminder', () => {
    expect(seoulDay(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01')
    expect(calendarEvent(source)).toMatchObject({
      start: { date: '2026-12-31' }, end: { date: '2027-01-01' },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 900 }] },
    })
  })

  it('preserves timed interviews, uses the specified end, and sends no private source details', () => {
    const event = calendarEvent({ ...source, kind: 'interview_2', starts_at: '2026-12-31T12:00:00+09:00', ends_at: '2026-12-31T12:45:00+09:00' })
    expect(event).toMatchObject({
      summary: '합성회사 · 2차 면접',
      start: { dateTime: '2026-12-31T03:00:00.000Z', timeZone: 'Asia/Seoul' },
      end: { dateTime: '2026-12-31T03:45:00.000Z', timeZone: 'Asia/Seoul' },
      reminders: { overrides: [{ method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 60 }] },
    })
    expect(Object.keys(event)).toEqual(['summary', 'start', 'end', 'reminders', 'extendedProperties'])
  })

  it('leaves unrelated events alone, avoids duplicates on replay, and removes canceled events', () => {
    const existing = [googleEvent('existing'), googleEvent('duplicate'), { id: 'private-unrelated' }]
    expect(planCalendarChanges([calendarEvent(source)], existing)).toEqual({ upsert: [], remove: ['duplicate'] })
    const moved = calendarEvent({ ...source, event_on: '2027-01-02' })
    expect(planCalendarChanges([moved], existing).upsert).toEqual([{ id: 'existing', event: moved }])
    expect(planCalendarChanges([], existing).remove).toEqual(['duplicate', 'existing'])
  })

  it('requests separately selected, offline Google consent and encrypts tokens for their owner', () => {
    const config = { clientId: 'synthetic', secret: 'synthetic', callback: 'https://calendar.example/api/google-calendar' }
    const url = new URL(googleConsent(config, 'state', 'verifier'))
    expect(url.searchParams.get('prompt')).toBe('consent select_account')
    expect(url.searchParams.get('scope')).toBe('openid email ' + calendarScope)
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.has('client_secret')).toBe(false)
    const key = Buffer.alloc(32, 7)
    const encrypted = protectToken('synthetic-refresh', key, 'owner')
    expect(encrypted).not.toContain('synthetic-refresh')
    expect(revealToken(encrypted, key, 'owner')).toBe('synthetic-refresh')
    expect(() => revealToken(encrypted, key, 'other')).toThrow()
  })
})
