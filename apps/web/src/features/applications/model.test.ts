import { describe, expect, it } from 'vitest'
import { applicationFormSchema } from './model'

describe('application form', () => {
  const blank = { companyName: '', title: '', postingUrl: '' }
  it('requires a company and trims each field', () => {
    expect(applicationFormSchema.safeParse(blank).success).toBe(false)
    expect(applicationFormSchema.parse({ ...blank, companyName: ' 합성회사 ' })).toEqual({ ...blank, companyName: '합성회사' })
  })
  it.each(['javascript:alert(1)', '//example.com', 'https://name:password@example.com', 'https://example.com/a b'])(
    'does not allow invalid external URL %s',
    (postingUrl) => expect(applicationFormSchema.safeParse({ ...blank, companyName: '합성회사', postingUrl }).success).toBe(false),
  )
})
