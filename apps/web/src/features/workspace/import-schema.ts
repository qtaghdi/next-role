import { z } from 'zod'
import { activities, decisionChoices, dispositions, formats, kinds, results, safeUrl } from './data'

const text = (max: number) => z.string().trim().min(1).max(max)
const url = text(2048).refine((input) => {
  try { safeUrl(input); return true } catch { return false }
})
const optional = <T extends z.ZodType>(schema: T) => schema.nullish()
const day = z.iso.date()
const time = z.iso.datetime({offset:true})
const stage = z.strictObject({
  kind:z.enum(Object.keys(kinds)),label:optional(text(160)),format:optional(z.enum(Object.keys(formats))),
  activity:z.enum(Object.keys(activities)),result:optional(z.enum(Object.keys(results))),
  decided_on:optional(day),planned_on:optional(day),starts_at:optional(time),ends_at:optional(time),
  venue:optional(text(500)),join_url:optional(url),notes:optional(text(20000)),
}).refine((s) => (s.kind !== 'other' || s.label) && !(s.starts_at && s.planned_on)
  && (!s.ends_at || s.starts_at && Date.parse(s.ends_at) >= Date.parse(s.starts_at))
  && (!s.decided_on || s.result)
  && (!s.result || s.activity==='completed' || (s.result==='withdrawn' && s.activity==='canceled')))

const entry = z.strictObject({
  source_id:z.uuid().transform((id) => id.toLowerCase()),
  fields:z.strictObject({
    company_name:text(120),title:optional(text(160)),posting_url:optional(url),role:optional(text(120)),
    region:optional(text(120)),education:optional(text(200)),experience:optional(text(200)),notes:optional(text(20000)),
    submitted_on:optional(day),deadline_on:optional(day),deadline_at:optional(time),
    intent:optional(z.enum(['planned','reviewing'])),tags:optional(z.array(text(40)).max(25)),
    rating:optional(z.number().int().min(1).max(5)),annual_salary_min_krw:optional(z.number().int().min(0).max(2147483647)),
    annual_salary_max_krw:optional(z.number().int().min(0).max(2147483647)),
  }).refine((f) => !(f.deadline_on && f.deadline_at)),
  submission_evidence:optional(z.literal('notion_explicit')),
  checklist:z.array(z.strictObject({label:text(160),checked:z.boolean()})).max(80).optional(),
  stages:z.array(stage).max(30).optional(),
  outcome:z.strictObject({
    decision:optional(z.enum(decisionChoices.map(([value]) => value))),
    disposition:z.enum(Object.keys(dispositions)),decision_on:optional(day),disposition_on:optional(day),note:optional(text(20000)),
  }).optional(),
}).refine((e) => !((e.stages?.length || e.outcome) && !(e.fields.submitted_on || e.submission_evidence)),{
  message:'전형이나 결과에는 지원일 또는 원본에 명시된 지원 근거가 필요해요.',
})

const batch = z.strictObject({version:z.literal(1),applications:z.array(entry).min(1).max(50)})
  .refine(({applications}) => new Set(applications.map((e) => e.source_id)).size === applications.length,
    {message:'같은 원본 ID가 두 번 들어 있어요.'})
export const maxImportSize = 1024 * 1024
export const parseImport = (raw: string) => {
  if (new TextEncoder().encode(raw).length > maxImportSize) throw new Error('1 MiB 이하의 JSON을 사용하세요.')
  let value: unknown
  try { value = JSON.parse(raw) } catch { throw new Error('JSON 형식을 확인해 주세요.') }
  const parsed = batch.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const index = issue?.path[0] === 'applications' && typeof issue.path[1] === 'number' ? issue.path[1]+1 : null
    const field = issue?.path.slice(index === null ? 0 : 2).join('.')
    if (issue?.code === 'custom' && /[가-힣]/.test(issue.message)) {
      throw new Error(`${index === null ? '' : `${index}번째 공고 · `}${issue.message}`)
    }
    throw new Error(`${index === null ? '가져올 데이터' : `${index}번째 공고`}${field ? ` · ${field}` : ''} 형식을 확인하세요. 예시는 ‘입력 예시’에서 볼 수 있어요.`)
  }
  return parsed.data.applications
}
export type ImportEntries = ReturnType<typeof parseImport>

const action = z.enum(['create','update'])
export const preview = z.object({
  preview:z.string().regex(/^[a-f\d]{64}$/),
  rows:z.array(z.object({
    source_id:z.uuid(),application_id:z.uuid().nullable(),company_name:z.string(),
    status:z.union([action,z.enum(['duplicate','review'])]),reason:z.string().nullable(),
    changes:z.array(z.object({field:z.string(),before:z.unknown(),after:z.unknown()})),
    checklist_count:z.number(),stage_count:z.number(),has_outcome:z.boolean(),submission_evidence:z.string().nullable(),
  })),
})
export const applied = z.object({
  applied:z.array(z.object({source_id:z.uuid(),application_id:z.uuid(),status:action})),
})
