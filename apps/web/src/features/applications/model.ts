import { z } from 'zod'

export const postingUrl = z.string().max(2048, '링크는 2,048자까지 입력할 수 있어요.').refine((value) => {
  if (!value) return true
  if (!/^https?:\/\//i.test(value) || /\s/.test(value)) return false
  try {
    const url = new URL(value)
    return Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}, 'http:// 또는 https://로 시작하는 공고 링크를 입력하세요.')

export const applicationFormSchema = z.object({
  companyName: z.string().trim().min(1, '회사명을 입력하세요.').max(120, '회사명은 120자까지 입력할 수 있어요.'),
  title: z.string().trim().max(160, '공고명은 160자까지 입력할 수 있어요.'),
  postingUrl: z.string().trim().pipe(postingUrl),
})
export type ApplicationForm = z.infer<typeof applicationFormSchema>

export const applicationRow = z.object({
  id: z.uuid(),
  company_name: z.string(),
  title: z.string().nullable(),
  posting_url: postingUrl.nullable(),
  created_at: z.iso.datetime({ offset: true }),
  revision: z.number().int().positive(),
})
export const checklistItem = z.object({ id: z.uuid(), label: z.string(), checked: z.boolean() })
export const applicationDetail = applicationRow.extend({ checklist: z.array(checklistItem) })

export type ApplicationRow = z.infer<typeof applicationRow>
export type ApplicationDetail = z.infer<typeof applicationDetail>
export type ApplicationGateway = {
  list: () => Promise<ApplicationRow[]>
  get: (id: string) => Promise<ApplicationDetail | null>
  create: (input: ApplicationForm, requestId: string) => Promise<string>
}
