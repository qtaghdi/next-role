import { createHash, randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { readPublicImage } from './public-image.js'

export const uploadAiCompanyLogo = async (db: SupabaseClient, connection: string, application: string, source: string) => {
  try {
    const target = await db.rpc('ai_company_logo_owner', { connection, application })
    if (target.error) return 'unavailable'
    if (!target.data) return 'skipped'
    const owner = z.uuid().parse(target.data)
    const { bytes, mime } = await readPublicImage(source)
    const id = randomUUID()
    const key = owner + '/' + id
    const storage = db.storage.from('next-role-files')
    const uploaded = await storage.upload(key, bytes, { contentType: mime, upsert: false })
    if (uploaded.error) return 'unavailable'

    const saved = await db.rpc('ai_attach_company_logo', {
      connection, application, blob_id: id, image_mime: mime, image_size: bytes.length,
      image_sha256: createHash('sha256').update(bytes).digest('hex'),
    })
    // An uncertain database result may already have attached this file.
    if (saved.error) return 'unavailable'
    if (saved.data === true) return 'attached'
    await storage.remove([key])
    return 'skipped'
  } catch {
    return 'unavailable'
  }
}
