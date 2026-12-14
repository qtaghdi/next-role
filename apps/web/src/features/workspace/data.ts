import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { UseQueryOptions } from '@tanstack/react-query'
import { TZDate } from '@date-fns/tz'
import { format } from 'date-fns'
import { z } from 'zod'
import { requestCalendarSync } from '../../platform/calendar-sync'

import { kinds } from './stage-kinds'
export { kinds } from './stage-kinds'

export const formats = { unknown: '미정', video: '화상', onsite: '대면', phone: '전화', online: '온라인 시험·과제' } as const
export const activities = { planned: '예정', waiting: '결과 대기', completed: '완료', canceled: '취소' } as const
export const results = { pass: '통과', fail: '탈락', no_show: '미응시', withdrawn: '철회' } as const
export const dispositions = { none: '미정', withdrawn: '지원 철회', offer_review: '오퍼 검토', accepted: '입사 확정', declined: '오퍼 거절', closed: '종료' } as const
export const documentKinds = { resume: '이력서', cover_letter: '자기소개서', portfolio: '포트폴리오', other: '기타' } as const
const decisions = { pass: '최종 합격', fail: '최종 불합격' } as const
const labels: Record<string, string> = { reviewing: '검토 중', planned: '지원 예정', submitted: '지원 완료', waiting: '결과 대기', in_progress: '전형 진행',
  final_pass: '최종 합격', final_fail: '최종 불합격', ...dispositions }
export const statusLabel = (value: string) => labels[value] ?? (value.endsWith('_pass') ? `${kinds[value.slice(0, -5) as keyof typeof kinds] ?? '전형'} 합격` : value)
const nullable = z.string().nullable()
const positive = z.number().int().nonnegative()
const id = z.uuid()
const kind = z.enum(Object.keys(kinds) as [keyof typeof kinds, ...(keyof typeof kinds)[]])
const stageSummary = z.object({ kind, label: nullable, planned_on: nullable, starts_at: nullable, activity: z.string() })
export const application = z.object({
  id, company_name: z.string(), revision: positive, title: nullable, posting_url: nullable, role: nullable, region: nullable, status: z.string(),
  archived_at: nullable, deadline_on: nullable, deadline_at: nullable, next_stage: stageSummary.nullable(),
  education: nullable, experience: nullable, notes: nullable, tags: z.array(z.string()), intent: z.string(),
  submitted_on: nullable, submission_evidence: nullable, rating: positive.nullable(),
  annual_salary_min_krw: positive.nullable(), annual_salary_max_krw: positive.nullable(),
})
const stage = stageSummary.extend({ id, attempt_no: positive, format: z.string(), result: nullable, decided_on: nullable,
  ends_at: nullable, venue: nullable, join_url: nullable, notes: nullable })
const question = z.object({ id, stage_id: id, kind: z.string(), question: z.string(), answer: nullable, reflection: nullable })
const checklist = z.object({ id, stage_id: id.nullable(), section: z.string(), label: z.string(), checked: z.boolean() })
const outcome = z.object({ decision: nullable, decision_on: nullable, disposition: z.string(), disposition_on: nullable, note: nullable })
export const detail = application.extend({ stages: z.array(stage), checklist: z.array(checklist), questions: z.array(question), outcome: outcome.nullable() })
export const agenda = z.object({ events: z.array(z.object({ event_id:id, application_id: id, company_name: z.string(), title: nullable,
  kind: z.union([kind, z.literal('deadline')]), label: nullable, event_on: z.string(), starts_at: nullable,ends_at:nullable })),
  upcoming: z.array(z.object({ application_id: id, company_name: z.string(), title: nullable, deadline_on: nullable, deadline_at: nullable })) })
const counts = z.object({ passed: positive, failed: positive, pending: positive, excluded: positive })
export const insights = z.object({ overall: counts, stages: z.array(counts.extend({ kind })), missing_dates: positive })
export const documents = z.object({
  documents: z.array(z.object({ id, name: z.string(), kind: z.string() })),
  versions: z.array(z.object({ id, document_id: id, version_no: positive, label: nullable, filename: nullable, storage_key: nullable, external_url: nullable, commit_sha: nullable,
    source_markdown: nullable.optional() })),
  submissions: z.array(z.object({ application_id: id, version_id: id, company_name: z.string(), title: nullable })),
})
export type Application = z.infer<typeof application>
export type Detail = z.infer<typeof detail>
export type Stage = z.infer<typeof stage>
export type Question = z.infer<typeof question>
export type Checklist = z.infer<typeof checklist>
export type Outcome = z.infer<typeof outcome>
export type DocumentVersion = z.infer<typeof documents>['versions'][number]
export type Counts = z.infer<typeof counts>
export type ScheduleEvent = z.infer<typeof agenda>['events'][number]
export type Payload = Record<string, string | number | boolean | string[] | null>

export const bucket = 'next-role-files'
export const rpc = async <T>(client: SupabaseClient, name: string, schema: z.ZodType<T>, args?: object): Promise<T> => {
  const { data, error } = await client.rpc(name, args)
  if (error?.code === '40001') throw new Error('다른 기기에서 먼저 변경했어요. 최신 기록을 불러오고 입력을 확인한 뒤 저장하세요.')
  if (error?.code === '42501') throw new Error('이 계정에는 작업 권한이 없어요.')
  if (error?.code === 'P0002') throw new Error('대상 기록을 찾을 수 없어요.')
  if (error?.message === 'SUBMISSION_REQUIRED') throw new Error('실제 지원일을 먼저 기록하세요.')
  if (error?.message === 'INVALID_CHECKLIST_ORDER') throw new Error('체크리스트 항목이 달라졌어요. 최신 기록을 불러온 뒤 순서를 다시 바꿔 주세요.')
  if (error?.message === 'STAGE_ALREADY_DECIDED') throw new Error('결과가 기록된 전형은 바로 취소할 수 없어요. 전형 수정에서 정정하세요.')
  if (error?.code?.startsWith('22') || error?.code?.startsWith('23')) throw new Error('입력값이나 첨부 파일을 확인하고 다시 시도하세요.')
  if (error) throw new Error('저장소에 연결할 수 없어요. 잠시 후 다시 시도하세요.')
  const parsed = schema.safeParse(data)
  if (!parsed.success) throw new Error('저장소 응답의 형식을 확인할 수 없어요.')
  return parsed.data
}
export const useWorkspaceQuery = <T>(client: SupabaseClient, name: string, schema: z.ZodType<T>, args?: object, options?: Pick<UseQueryOptions<T>, 'placeholderData' | 'enabled'>) =>
  useQuery({ queryKey: ['workspace', name, args], queryFn: () => rpc(client, name, schema, args), ...options })
export const useWorkspaceMutation = <T>(work: (input: T) => Promise<unknown>) => {
  const cache = useQueryClient()
  return useMutation({ mutationFn: work, onSuccess: async () => {
    await Promise.all([cache.invalidateQueries({ queryKey: ['workspace'] }), cache.invalidateQueries({ queryKey: ['applications'] })])
  } })
}
const scheduleOperations = new Set(['edit', 'set_archive', 'record_submission', 'set_outcome', 'cancel_stage', 'save_stage'])
export const change = async (client: SupabaseClient, row: Pick<Application,'id'|'revision'>, operation: string, payload: Payload) => {
  const revision = await rpc(client, 'workspace_change', positive, { operation, application_id: row.id, expected_revision: row.revision, payload })
  if (scheduleOperations.has(operation)) requestCalendarSync(client)
  return revision
}
export const editApplication = async (
  client: SupabaseClient, row: Pick<Application,'id'|'revision'>, fields: Payload, submissionDate: string | null,
  checklistLabels: { id: string; label: string }[], checklistOrders: string[][],
) => {
  const revision = await rpc(client,'workspace_edit_application',positive,{
    target_id:row.id, expected_revision:row.revision, fields, submission_date:submissionDate, checklist_labels:checklistLabels,
    ...(checklistOrders.length ? {checklist_orders:checklistOrders} : {}),
  })
  requestCalendarSync(client)
  return revision
}
export const documentChange = (client: SupabaseClient, operation: string, payload: Payload) =>
  rpc(client, 'workspace_document_change', z.object({ id, storage_key: z.string().optional() }), { operation, payload })

export const seoul = 'Asia/Seoul'
export const today = () => format(TZDate.tz(seoul), 'yyyy-MM-dd')
export const displayDate = (day: string | null, instant: string | null) => instant
  ? format(TZDate.tz(seoul, instant), 'yyyy-MM-dd HH:mm') : day ?? '미정'
export const localTime = (iso?: string | null) => iso ? format(TZDate.tz(seoul, iso), "yyyy-MM-dd'T'HH:mm") : ''
export const toInstant = (local: string) => local ? new TZDate(`${local}:00+09:00`, seoul).toISOString() : null
export const readText = (form: FormData, field: string) => String(form.get(field) ?? '').trim()
export const readNullable = (form: FormData, field: string) => readText(form, field) || null
export const readNumber = (form: FormData, field: string) => readText(form, field) ? Number(readText(form, field)) : null
export const formatMoney = (min: number | null, max: number | null) => {
  const format = (amount: number) => new Intl.NumberFormat('ko-KR').format(amount) + '원'
  return min !== null && max !== null ? `${format(min)} ~ ${format(max)}` : min !== null ? `${format(min)} 이상` : max !== null ? `${format(max)} 이하` : '미정'
}
export const selection = (map: Record<string, string>) => Object.entries(map)
export const decisionChoices = selection(decisions)
export const label = (map: Record<string, string>, key: string | null) => key ? map[key] ?? key : '미정'
export const safeUrl = (value: string) => {
  const url = new URL(value)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('http:// 또는 https:// 링크를 입력하세요.')
  return url.href
}

export const backupManifest = z.looseObject({
  schema_version:z.literal(1),
  blobs:z.array(z.looseObject({storage_key:z.string().regex(/^[0-9a-f-]+\/[0-9a-f-]+$/),size:z.number().int(),sha256:z.string()})),
})
