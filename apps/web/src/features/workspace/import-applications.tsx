import { Button } from '@oddmash/ui/button'
import { Checkbox } from '@oddmash/ui/checkbox'
import { Textarea } from '@oddmash/ui/textarea'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { z } from 'zod'
import { useDraftGuard } from '../../app/leave-guard'
import { ErrorMessage, FileField, Fold, StableButtonLabel } from './controls'
import { applicationQueries, kinds, rpc, useWorkspaceMutation } from './data'
import { applied, maxImportSize, parseImport, preview } from './import-schema'
import type { ImportEntries } from './import-schema'
import { ApplicationBreadcrumb, PageHeading } from './presentation'

const statusLabel = { create:'신규 추가', update:'기존 공고 수정', duplicate:'중복 · 건너뜀', review:'확인 필요' }
const reasons: Record<string,string> = {
  already_imported:'같은 원본을 이미 가져왔어요.',
  same_fields:'기존 공고와 내용이 같아요.',
  batch_duplicate:'이번 파일 안에 같은 공고로 보이는 행이 있어요.',
  ambiguous:'기존 공고와 확실히 구분할 수 없어요. 링크를 확인하세요.',
  archived:'보관된 공고는 가져오기에서 수정하지 않아요.',
}
const fieldNames: Record<string,string> = {
  company_name:'회사', title:'공고명', posting_url:'공고 링크', role:'직군', region:'지역', education:'학력',
  experience:'경력', notes:'메모', intent:'지원 계획', deadline_on:'마감일', deadline_at:'마감 시각',
  tags:'태그', annual_salary_min_krw:'최소 연봉', annual_salary_max_krw:'최대 연봉', rating:'평점', submitted_on:'지원일',
}
const example = JSON.stringify({version:1,applications:[{
  source_id:'11111111-1111-4111-8111-111111111111',
  fields:{company_name:'예시 회사',title:'프론트엔드 개발자',posting_url:'https://example.com/jobs/frontend'},
  checklist:[{label:'제출 자료 준비',checked:false}],
}]},null,2)
const showValue = (value: unknown) => Array.isArray(value) ? value.join(', ') || '—' : value == null ? '—' : String(value)
type Review = z.infer<typeof preview>
const canApply = (status: string) => status==='create' || status==='update'

export const ImportApplications = ({ client }: { client: SupabaseClient }) => {
  const [params] = useSearchParams()
  const id = z.uuid().safeParse(params.get('draft'))
  const draft = useQuery({
    queryKey: ['import-ai-draft', id.data],
    queryFn: () => rpc(client, 'workspace_ai_draft', z.unknown(), { draft_id: id.data }),
    enabled: id.success, gcTime: 0,
  })
  if (!params.has('draft')) return <ImportForm client={client} />
  if (id.success && draft.data) {
    return <ImportForm key={id.data} client={client} initialRaw={JSON.stringify(draft.data, null, 2)} />
  }
  return <div className="nr-document-page">
    <ApplicationBreadcrumb current="일괄 가져오기" />
    <PageHeading title="공고 일괄 가져오기" />
    {id.success && draft.isPending ? <p role="status">초안을 불러오는 중이에요.</p> : <>
      <p role="alert">{draft.isError ? '초안을 불러오지 못했어요.' : '초안이 만료됐거나 접근할 수 없어요.'}</p>
      {draft.isError && <Button onClick={() => void draft.refetch()}>다시 시도</Button>}
      <Link className="nr-secondary-link" to="/applications/import">일괄 가져오기</Link>
    </>}
  </div>
}

const ImportForm = ({ client, initialRaw = '' }: { client: SupabaseClient; initialRaw?: string }) => {
  const [raw,setRaw] = useState(initialRaw)
  const [problem,setProblem] = useState<unknown>()
  const [review,setReview] = useState<(Review & { entries:ImportEntries }) | null>(null)
  const [selected,setSelected] = useState<string[]>([])
  const [reading,setReading] = useState(false)
  const [finished,setFinished] = useState<z.infer<typeof applied> | null>(null)
  const previewTitle = useRef<HTMLHeadingElement>(null)
  const resultTitle = useRef<HTMLHeadingElement>(null)
  useDraftGuard(Boolean(raw.trim()) && raw !== initialRaw && !finished)
  const check = useMutation({mutationFn:async (entries:ImportEntries) => ({
    ...await rpc(client,'workspace_application_import',preview,{entries}),entries,
  })})
  const apply = useWorkspaceMutation(async (current: NonNullable<typeof review>) => {
    const result = await rpc(client,'workspace_application_import',applied,{
      entries:current.entries,expected_preview:current.preview,selected_ids:selected,
    })
    setFinished(result)
    setSelected([])
  },[...applicationQueries,'workspace_documents'])
  useLayoutEffect(() => { if (review) previewTitle.current?.focus() },[review])
  useLayoutEffect(() => { if (finished) resultTitle.current?.focus() },[finished])
  const pending = reading || check.isPending || apply.isPending
  const resetReview = () => {
    setReview(null)
    setSelected([])
    setFinished(null)
    setProblem(null)
    check.reset()
    apply.reset()
  }
  const updateInput = (value: string) => {
    resetReview()
    setRaw(value)
  }
  return <div className="nr-document-page">
    <ApplicationBreadcrumb current="일괄 가져오기" />
    <PageHeading title="공고 일괄 가져오기" description={initialRaw ? 'AI가 보낸 초안이에요. 내용을 확인한 뒤 가져오세요.' : 'Notion이나 AI가 정리한 공고를 확인한 뒤, 필요한 항목만 추가하거나 수정해요.'} />
    <form className="nr-reading-section" onSubmit={(event) => {
      event.preventDefault()
      resetReview()
      try {
        const entries = parseImport(raw)
        check.mutate(entries,{onSuccess:setReview})
      } catch (error) { setProblem(error) }
    }}>
      <div className="grid gap-2">
        <label className="font-medium" htmlFor="import-json">공고 JSON</label>
        <Textarea id="import-json" value={raw} onChange={(event) => updateInput(event.target.value)}
          rows={8} disabled={pending} spellCheck={false} className="w-full font-mono"
          aria-describedby="import-help" />
        <p className="text-sm text-muted" id="import-help">버전 1 JSON을 붙여 넣거나 파일을 열어 주세요. 한 번에 공고 50개, 최대 1 MiB까지 가능해요.</p>
      </div>
      <div className="grid gap-2">
        <FileField label="JSON 파일 열기" accept=".json,application/json" disabled={pending}
          description="파일을 열면 위 입력칸에 내용을 채워요. 불러온 내용은 입력칸에서 수정할 수 있어요." onFileChange={async (file) => {
            if (!file) return
            if (file.size > maxImportSize) { setProblem(new Error('1 MiB 이하의 JSON을 사용하세요.')); return }
            setReading(true)
            try { updateInput(await file.text()) } catch { setProblem(new Error('파일을 읽을 수 없어요.')) }
            finally { setReading(false) }
          }} />
      </div>
      <Fold title="입력 예시"><pre className="whitespace-pre-wrap break-all text-xs">{example}</pre></Fold>
      <div><Button type="submit" disabled={pending || !raw.trim()}><StableButtonLabel pending={check.isPending} text="가져올 내용 검토" pendingText="검토 중…" /></Button></div>
      <ErrorMessage error={problem ?? check.error} />
    </form>
    {review && !finished && <section className="nr-reading-section" aria-labelledby="import-review-title">
      <h2 id="import-review-title" ref={previewTitle} tabIndex={-1} className="font-semibold">검토 결과</h2>
      <p className="text-sm text-muted">기존 공고는 표시된 기본 정보만 바뀌어요. 기존 전형과 체크리스트, 제출 자료는 유지돼요.</p>
      <p className="text-sm">{Object.entries(statusLabel).map(([key,label]) =>
        `${label} ${review.rows.filter((row) => row.status===key).length}건`).join(' · ')}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={pending || !review.rows.some((row) => row.status==='create')}
          onClick={() => setSelected(review.rows.filter((row) => row.status==='create').map((row) => row.source_id))}>신규만 모두 선택</Button>
        <Button size="sm" variant="ghost" disabled={pending || !selected.length} onClick={() => setSelected([])}>선택 해제</Button>
      </div>
      <ul className="nr-version-list">
        {review.rows.map((row) => {
          const entry = review.entries.find((item) => item.source_id===row.source_id)
          return <li key={row.source_id} className="nr-library-document">
            <div className="flex flex-wrap items-center gap-2">
              {canApply(row.status) && <label className="inline-flex items-center gap-2">
                <Checkbox checked={selected.includes(row.source_id)} disabled={pending} onChange={(event) => {
                  const checked = event.target.checked
                  setSelected((prior) => checked ? [...prior,row.source_id] : prior.filter((id) => id!==row.source_id))
                }} />
                <span className="sr-only">{statusLabel[row.status]} 선택: </span><strong>{row.company_name}</strong>
                {entry?.fields.title && <span className="break-words">{entry.fields.title}</span>}
              </label>}
              {!canApply(row.status) && <strong>{row.company_name} {entry?.fields.title}</strong>}
              <span className="text-sm text-muted">{statusLabel[row.status]}</span>
              {row.application_id && <Link className="text-sm underline" to={`/applications/${row.application_id}`}>기존 공고 보기</Link>}
            </div>
            {row.reason && <p className="text-sm text-muted">{reasons[row.reason]}</p>}
            {canApply(row.status) && row.changes.length > 0 && <Fold title={row.status==='create' ? '등록 내용 보기' : '바뀌는 항목 보기'}>
              <dl className="space-y-2 break-words text-sm">
                {row.changes.map((change) => <div key={change.field}>
                  <dt className="font-medium">{fieldNames[change.field] ?? change.field}</dt>
                  <dd className="m-0 whitespace-pre-wrap">{row.status==='update' ? `${showValue(change.before)} → ` : ''}{showValue(change.after)}</dd>
                </div>)}
              </dl>
            </Fold>}
            {row.status==='create' && (row.checklist_count > 0 || row.stage_count > 0 || row.has_outcome || row.submission_evidence) &&
              <Fold title={`전형 ${row.stage_count}개 · 체크리스트 ${row.checklist_count}개`}>
                {row.submission_evidence && <p className="text-sm">Notion 원본에 명시된 지원 근거를 보존해요.</p>}
                <ul className="text-sm">{entry?.stages?.map((stage,index) =>
                  <li key={index}>{kinds[stage.kind as keyof typeof kinds] ?? stage.kind}{stage.label && ` · ${stage.label}`}{stage.planned_on && ` · ${stage.planned_on}`}{stage.starts_at && ` · ${stage.starts_at}`}</li>)}
                  {entry?.checklist?.map((item,index) => <li key={`check-${index}`}>{item.checked ? '완료' : '미완료'} · {item.label}</li>)}
                  {entry?.outcome && <li>최종 결과 포함</li>}
                </ul>
              </Fold>}
          </li>
        })}
      </ul>
      <ErrorMessage error={apply.error} />
      <p role="status" className="text-sm text-muted">{selected.length}건 선택됨</p>
      <div><Button disabled={pending || !selected.length} onClick={() => apply.mutate(review)}>
        <StableButtonLabel pending={apply.isPending} text="선택한 공고 반영" pendingText="반영 중…" />
      </Button></div>
    </section>}
    {finished && <section className="nr-reading-section" aria-labelledby="import-result">
      <h2 id="import-result" ref={resultTitle} tabIndex={-1} className="font-semibold">{finished.applied.length}건을 반영했어요.</h2>
      <ul>{finished.applied.map((row) => <li key={row.source_id}><Link className="underline" to={`/applications/${row.application_id}`}>
        {review?.rows.find((item) => item.source_id===row.source_id)?.company_name ?? '공고'} · {statusLabel[row.status]}
      </Link></li>)}</ul>
      <Link className="nr-secondary-link justify-self-start" to="/applications">공고 목록으로</Link>
    </section>}
  </div>
}
