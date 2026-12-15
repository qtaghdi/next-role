import { aiConfiguration, aiDatabase, aiJson } from '../server/ai-config.js'
import { aiEventsKey, deliverDeadlineEvents, safeEqual } from '../server/ai-deadline-events.js'

export const maxDuration = 60

export default {
  async fetch(request: Request) {
    if (request.method !== 'GET') return aiJson({ error:'method_not_allowed' },405)
    const secret = process.env.CRON_SECRET
    if (!secret || !safeEqual(request.headers.get('authorization') ?? '', 'Bearer ' + secret)) {
      return aiJson({ error:'unauthorized' },401)
    }
    const config = aiConfiguration()
    const key = aiEventsKey()
    if (!config || !key) return aiJson({ error:'unavailable' },503)
    try {
      const result = await deliverDeadlineEvents(aiDatabase(config),key,config.origin)
      return aiJson(result,result.failed ? 502 : 200)
    } catch { return aiJson({ error:'delivery_failed' },502) }
  },
}
