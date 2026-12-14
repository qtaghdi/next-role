import { Badge } from '@oddmash/ui/badge'
import type { BadgeProps } from '@oddmash/ui/badge'
import { Button } from '@oddmash/ui/button'
import { EmptyState } from '@oddmash/ui/empty-state'
import { Input } from '@oddmash/ui/input'
import { Textarea } from '@oddmash/ui/textarea'
import { Select } from '@oddmash/ui/select'
import { Table } from '@oddmash/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@oddmash/ui/tabs'
import { Archive, ArchiveRestore, BriefcaseBusiness, CalendarDays, ChevronRight, CircleDot, ClipboardCheck, Columns3, ExternalLink, Files, Link2, MapPin, NotebookPen, Pencil, Search, Send } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Checkbox } from '@oddmash/ui/checkbox'
import { applicationPageLabel, usePageTitle } from '../../app/page-title'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  application, detail, useWorkspaceQuery, useWorkspaceMutation, change, displayDate, formatMoney,
  statusLabel, formats, activities, results, kinds, dispositions, decisionChoices,
  selection, label, readText, readNullable, readNumber, localTime, toInstant, today,
} from './data'
import type { Stage, Detail, Outcome, Question, Checklist, Payload } from './data'
import { Choice, ConfirmAction, ConfirmDelete, Field, Fold, Note, SaveForm, QueryError, ErrorMessage, StableButtonLabel } from './controls'
import { Placeholder, LoadingRegion } from './loading'
import { CompanyLogo, SubmissionPanel } from './documents'
import { AddApplicationLink,ApplicationBreadcrumb,Icon,PageHeading,SectionHeading } from './presentation'

type ClientProps = { client: SupabaseClient }
const applicationStatusTones: Record<string, BadgeProps['tone']> = {
  planned:'accent', submitted:'info', in_progress:'active', waiting:'warning', offer_review:'warning',
  accepted:'success', final_fail:'danger', declined:'danger',
}
const placeholderRows = ['first','second','third']
const ApplicationStatus = ({ status }: { status: string }) => (
  <Badge className="nr-application-status whitespace-nowrap" tone={status.endsWith('_pass') ? 'success' : applicationStatusTones[status]}>
    {statusLabel(status)}
  </Badge>
)

export const WorkspaceList = ({ client }: ClientProps) => {
  const [params,setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const region = params.get('region') ?? ''
  const role = params.get('role') ?? ''
  const status = params.get('status') ?? ''
  const archived = params.get('scope') === 'archived'
  const compare = params.get('compare') === '1'
  const hasFilters = Boolean(search || region || role || status)
  const updateList = (values: Record<string,string>) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    for (const [key,value] of Object.entries(values)) {
      if (value) next.set(key,value)
      else next.delete(key)
    }
    return next
  },{replace:true})
  const resetFilters = () => updateList({q:'',region:'',role:'',status:''})
  const query = useWorkspaceQuery(client, 'workspace_list', z.array(application), { include_archived: archived })
  const rows = query.data ?? []
  const loading = query.isPending
  const columns = ['회사·공고','직군','지역','상태','마감','전형 일정',...(compare ? ['학력','경력','예상 연봉','평점','비고'] : [])]
  const options = (values: (string | null)[]) => [...new Set(values.filter((x): x is string => Boolean(x)))].sort()
  const visible = rows.filter((x) => (!search.trim() || [x.company_name,x.title,x.region,x.role].join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    && (!region || region === x.region) && (!role || role === x.role) && (!status || status === x.status))
  const filter = (title: string, selected: string, set: (val: string) => void, values: string[], display: (value: string) => string = (value) => value) => (
    <div className="nr-list-filter">
      <Select aria-label={title} value={selected} onValueChange={set}
        options={[{ value:'', label:`${title} 전체` }, ...[...new Set([...values,...(selected ? [selected] : [])])].map((value) => ({ value, label:display(value) }))]} />
    </div>)
  const panel = <>
    <div className="nr-list-filters" role="group" aria-label="목록 검색 및 필터">
      <Input aria-label="공고 검색" leadingIcon={<Icon icon={Search} />} type="search" value={search}
        onChange={(event) => updateList({q:event.target.value})} placeholder="회사·공고 검색" />
      {filter('지역', region, (value) => updateList({region:value}), options(rows.map((x) => x.region)))}
      {filter('직군', role, (value) => updateList({role:value}), options(rows.map((x) => x.role)))}
      {filter('상태', status, (value) => updateList({status:value}), options(rows.map((x) => x.status)), statusLabel)}
      <Button className="nr-list-reset" size="sm" variant="ghost" disabled={!hasFilters} onClick={resetFilters}>필터 초기화</Button>
    </div>
    <p role="status" className="sr-only">{loading ? '공고 목록을 불러오는 중이에요.' : ''}</p>
    <QueryError error={query.error} retry={() => void query.refetch()} />
    {query.data && visible.length === 0 && <EmptyState className="space-y-2">
      <p>{archived ? '표시할 보관 공고가 없어요.' : rows.length ? '조건에 맞는 공고가 없어요.' : '첫 공고를 추가해 보세요.'}</p>
    </EmptyState>}
    {(loading || visible.length > 0) && <>
      <p className="nr-table-hint">옆으로 밀어 더 보기</p>
      <div className="nr-table-wrap" role="region" aria-label="공고 목록" aria-busy={loading} tabIndex={0}>
        <Table className="nr-table">
          <thead><tr>
            {columns.map((name) =>
              <th key={name} scope="col" className="whitespace-nowrap">{name}</th>)}
            <th scope="col"><span className="sr-only">상세</span></th>
          </tr></thead>
          <tbody>{loading ? placeholderRows.map((key) => <tr key={key} aria-hidden="true" className="nr-application-placeholder-row">
            <td className="min-w-36">
              <Placeholder className="h-3 w-24" />
              <Placeholder className="mt-1.5 h-2.5 w-20" />
            </td>
            {columns.slice(1).map((name) => <td key={name}><Placeholder className="h-3 w-10" /></td>)}
            <td className="nr-row-chevron" />
          </tr>) : visible.map((row) => <tr key={row.id} className="nr-application-row">
            <th scope="row" className="min-w-36"><Link className="nr-company-link" to={`/applications/${row.id}`} state={{listSearch:params.toString()}}>{row.company_name}</Link>
              {row.title && <span className="block font-normal opacity-80">{row.title}</span>}</th>
            <td className="px-2">{row.role ?? '—'}</td><td className="px-2">{row.region ?? '—'}</td><td className="px-2"><ApplicationStatus status={row.status} /></td>
            <td className="px-2">{displayDate(row.deadline_on,row.deadline_at)}</td>
            <td className="px-2">{row.next_stage ? `${row.next_stage.label ?? kinds[row.next_stage.kind]} · ${displayDate(row.next_stage.planned_on,row.next_stage.starts_at)}` : '—'}</td>
            {compare && <><td className="px-2">{row.education ?? '—'}</td><td className="px-2">{row.experience ?? '—'}</td>
              <td className="px-2">{formatMoney(row.annual_salary_min_krw,row.annual_salary_max_krw)}</td>
              <td className="px-2">{row.rating ?? '—'}</td><td className="px-2">{row.tags.join(', ') || '—'}</td></>}
            <td className="nr-row-chevron"><Icon icon={ChevronRight} /></td>
          </tr>)}</tbody>
        </Table>
      </div>
    </>}
  </>

  return <section className="nr-application-list space-y-4">
    <PageHeading title="공고" action={<AddApplicationLink />} />
    <Tabs value={archived ? 'archived' : 'active'} onValueChange={(value) => updateList({scope:value === 'archived' ? 'archived' : '',region:'',role:'',status:''})}>
      <div className="nr-application-toolbar">
        <TabsList aria-label="공고 범위">
          <TabsTrigger value="active"><Icon icon={Files} />공고 목록</TabsTrigger>
          <TabsTrigger value="archived"><Icon icon={Archive} />보관함</TabsTrigger>
        </TabsList>
        <Button size="sm" variant={compare ? 'secondary' : 'ghost'} aria-pressed={compare} onClick={() => updateList({compare:compare ? '' : '1'})}>
          <Icon icon={Columns3} />비교 열
        </Button>
      </div>
      <TabsContent value="active" className="space-y-4">{!archived && panel}</TabsContent>
      <TabsContent value="archived" className="space-y-4">{archived && panel}</TabsContent>
    </Tabs>
  </section>
}

const Edit = ({ row, client, titleInput, refresh, close, summaryId }: ClientProps & {
  row: Detail; summaryId: string; titleInput: RefObject<HTMLInputElement | null>; refresh: () => Promise<void>; close: (saved: boolean) => void
}) => {
  const [draftBase] = useState(row)
  const mutation = useWorkspaceMutation((payload: Payload) => change(client,draftBase,'edit',payload))
  useLayoutEffect(() => { titleInput.current?.focus() },[titleInput])
  return <SaveForm pending={mutation.isPending} error={mutation.error} text="변경 저장" after={<>
    <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => close(false)}>취소</Button>
    {mutation.error && <Button type="button" variant="ghost" onClick={() => void refresh()}>입력을 버리고 최신 기록 불러오기</Button>}
  </>} onSubmit={async (form) => {
    const time = readText(form,'deadline_at')
    await mutation.mutateAsync({
      company_name: readText(form,'company_name'), title: readNullable(form,'title'), posting_url: readNullable(form,'posting_url'),
      role: readNullable(form,'role'), region: readNullable(form,'region'), education: readNullable(form,'education'), experience: readNullable(form,'experience'),
      annual_salary_min_krw: readNumber(form,'annual_salary_min_krw'), annual_salary_max_krw: readNumber(form,'annual_salary_max_krw'),
      rating: readNumber(form,'rating'), notes: readNullable(form,'notes'), intent: readText(form,'intent'),
      deadline_on: time ? null : readNullable(form,'deadline_on'), deadline_at: time === localTime(draftBase.deadline_at) ? draftBase.deadline_at : toInstant(time),
      tags: readText(form,'tags').split(',').map((value) => value.trim()).filter(Boolean),
    })
    close(true)
  }}>
    <ApplicationSummary row={draftBase} client={client} summaryId={summaryId} editing titleInput={titleInput}
      actions={<span className="text-sm text-muted">공고 편집 중</span>} />
  </SaveForm>
}

const SubmissionDate = ({ row, client }: ClientProps & { row: Detail }) => {
  const mutation = useWorkspaceMutation((payload: Payload) => change(client,row,'record_submission',payload))
  return <SaveForm pending={mutation.isPending} error={mutation.error} text="지원일 저장"
    onSubmit={(form) => mutation.mutateAsync({ submitted_on: readText(form,'submitted_on') })}>
    <Field name="submitted_on" label="실제 지원일" type="date" required defaultValue={row.submitted_on ?? today()} />
  </SaveForm>
}
const FinalOutcome = ({ row, client }: ClientProps & { row: Detail }) => {
  const mutation = useWorkspaceMutation((payload: Payload) => change(client,row,'set_outcome',payload))
  const existing: Outcome | null = row.outcome
  return <SaveForm pending={mutation.isPending} error={mutation.error} text="결과 저장" onSubmit={(form) => mutation.mutateAsync(Object.fromEntries(
    ['decision','decision_on','disposition','disposition_on','note'].map((key) => [key,readNullable(form,key)])
  ))}>
    <div className="grid gap-3 sm:grid-cols-2">
      <Choice name="decision" label="최종 결과" defaultValue={existing?.decision} options={[['','미기록'],...decisionChoices]} />
      <Field name="decision_on" label="결과 확인일" type="date" defaultValue={existing?.decision_on ?? ''} />
      <Choice name="disposition" label="최종 진행 상태" defaultValue={existing?.disposition} options={selection(dispositions)} />
      <Field name="disposition_on" label="진행 상태 변경일" type="date" defaultValue={existing?.disposition_on ?? ''} />
    </div>
    <Note name="note" label="결과 메모" defaultValue={existing?.note ?? ''} />
  </SaveForm>
}

const ChecklistPanel = ({ client,row,items,stageId,section }: ClientProps & { row: Detail; items: Checklist[]; stageId: string | null; section: string }) => {
  const mutation = useWorkspaceMutation(({ op,payload }: { op: string; payload: Payload }) => change(client,row,op,payload))
  const save = (payload: Payload) => mutation.mutateAsync({ op:'save_checklist',payload })
  return <div className="space-y-3">
    {items.length > 0 && <ul className="m-0 list-none space-y-2 p-0">
      {items.map((item) => <li className="nr-checklist-row" key={item.id}>
        <label className="flex min-w-0 items-center gap-2"><Checkbox checked={item.checked} disabled={mutation.isPending}
          onChange={(event) => void save({ id:item.id,checked:event.target.checked }).catch(() => undefined)} /><span>{item.label}</span></label>
        <div className="nr-checklist-actions">
          <Fold title="이름 수정"><SaveForm pending={mutation.isPending} text="수정 저장"
            onSubmit={(form) => save({ id:item.id,label:readText(form,'label') })}>
            <Field name="label" label="항목" required defaultValue={item.label} />
          </SaveForm></Fold>
          <ConfirmDelete label="삭제" title="체크리스트 항목을 삭제할까요?" detail={item.label} disabled={mutation.isPending}
            onConfirm={() => mutation.mutate({op:'remove_checklist',payload:{id:item.id}})} />
        </div>
      </li>)}
    </ul>}
    <Fold title="체크리스트 항목 추가">
      <SaveForm pending={mutation.isPending} text="항목 추가" onSubmit={(form) => {
        return save({ label:readText(form,'label'),stage_id:stageId,section })
      }}><Field name="label" label="새 체크리스트 항목" required maxLength={160} /></SaveForm>
    </Fold>
    <ErrorMessage error={mutation.error} />
  </div>
}
const StageForm = ({ client,row,stage }: ClientProps & { row: Detail; stage?: Stage }) => {
  const mutation = useWorkspaceMutation((payload: Payload) => change(client,row,'save_stage',payload))
  return <SaveForm pending={mutation.isPending} error={mutation.error} text={stage ? '전형 저장' : '전형 추가'} onSubmit={(form) => {
    const start=readText(form,'starts_at')
    return mutation.mutateAsync({
      id:stage?.id ?? null,kind:stage?.kind ?? readText(form,'kind'),label:readNullable(form,'label'),
      venue:readNullable(form,'venue'),join_url:readNullable(form,'join_url'),notes:readNullable(form,'notes'),
      format:readText(form,'format'),activity:readText(form,'activity'),result:readNullable(form,'result'),
      decided_on:readNullable(form,'decided_on'),planned_on:start ? null : readNullable(form,'planned_on'),
      starts_at:toInstant(start),ends_at:toInstant(readText(form,'ends_at')),
    })
  }}>
    <div className="grid gap-3 sm:grid-cols-2">
      {!stage && <Choice name="kind" label="전형 종류" options={selection(kinds)} />}
      <Field name="label" label="전형 별칭 (기타 선택 시 필수)" defaultValue={stage?.label ?? ''} />
      <Choice name="format" label="방식" defaultValue={stage?.format} options={selection(formats)} />
      <Choice name="activity" label="전형 진행 상태" defaultValue={stage?.activity} options={selection(activities)} />
      <Field name="planned_on" label="전형 날짜" type="date" defaultValue={stage?.planned_on ?? ''} />
      <Field name="starts_at" label="시작 일시 (한국 시간)" type="datetime-local" defaultValue={localTime(stage?.starts_at)} />
      <Field name="ends_at" label="종료 일시 (선택)" type="datetime-local" defaultValue={localTime(stage?.ends_at)} />
      <Field name="venue" label="장소" defaultValue={stage?.venue ?? ''} />
      <Field name="join_url" label="접속 링크" type="url" defaultValue={stage?.join_url ?? ''} />
      <Choice name="result" label="전형 결과" defaultValue={stage?.result} options={[['','미기록'],...selection(results)]} />
      <Field name="decided_on" label="결과 확인일" type="date" defaultValue={stage?.decided_on ?? ''} />
    </div>
    <Note name="notes" label="전형 메모" defaultValue={stage?.notes ?? ''} />
    {mutation.isSuccess && <p role="status">전형 기록을 저장했어요.</p>}
  </SaveForm>
}

const QuestionForm = ({ client,row,stage,question }: ClientProps & { row: Detail; stage: Stage; question?: Question }) => {
  const mutation = useWorkspaceMutation(({ op,payload }: { op: string; payload: Payload }) => change(client,row,op,payload))
  return <SaveForm pending={mutation.isPending} error={mutation.error} text={question ? '질문 저장' : '질문 추가'} after={question &&
    <ConfirmDelete label="질문 삭제" title="면접 질문을 삭제할까요?" detail={question.question} disabled={mutation.isPending}
      onConfirm={() => mutation.mutate({op:'remove_question',payload:{id:question.id}})} />}
    onSubmit={(form) => mutation.mutateAsync({
      op:'save_question',payload:{ id:question?.id ?? null,stage_id:stage.id,kind:readText(form,'kind'),question:readText(form,'question'),
        answer:readNullable(form,'answer'),reflection:readNullable(form,'reflection') },
    })}>
    <Choice name="kind" label="질문 종류" defaultValue={question?.kind} options={[['expected','예상 질문'],['actual','실제 질문']]} />
    <Note name="question" label="질문" required maxLength={3000} defaultValue={question?.question ?? ''} />
    <Note name="answer" label="답변" defaultValue={question?.answer ?? ''} />
    <Note name="reflection" label="보완할 점" defaultValue={question?.reflection ?? ''} />
  </SaveForm>
}

const StageCard = ({ stage,row,client }: ClientProps & { stage: Stage; row: Detail }) => {
  const cancel = useWorkspaceMutation(() => change(client,row,'cancel_stage',{id:stage.id}))
  const interview = stage.kind.startsWith('interview') || stage.kind === 'final_interview'
  return <article className="nr-stage space-y-3">
    <h3 className="text-base font-semibold">{stage.label ?? kinds[stage.kind]} {stage.attempt_no > 1 && `· 시도 ${stage.attempt_no}`}</h3>
    <p className="text-sm text-muted">{displayDate(stage.planned_on,stage.starts_at)}{stage.ends_at && ` ~ ${displayDate(null,stage.ends_at)}`} · {label(formats,stage.format)} · {label(activities,stage.activity)}{stage.result && ` · ${label(results,stage.result)}`}</p>
    {stage.venue && <p>{stage.venue}</p>}{stage.join_url && <External url={stage.join_url}>접속 링크</External>}
    {stage.notes && <p className="whitespace-pre-wrap">{stage.notes}</p>}
    <Fold title="전형 수정"><StageForm client={client} row={row} stage={stage} /></Fold>
    {stage.activity === 'canceled' ? <Button size="sm" variant="ghost" disabled>전형 취소됨</Button> : !stage.result &&
      <ConfirmAction label="전형 취소" title="이 전형을 취소할까요?" detail={stage.label ?? kinds[stage.kind]}
        confirmLabel="전형 취소" disabled={cancel.isPending} onConfirm={() => cancel.mutate()} />}
    <ErrorMessage error={cancel.error} />
    {interview && <>
      {[['prepare','면접 준비'],['reflect','면접 후']].map(([section,title]) => <Fold key={section} title={title}>
        <ChecklistPanel client={client} row={row} items={row.checklist.filter((x) => x.stage_id===stage.id && x.section===section)} stageId={stage.id} section={section} />
      </Fold>)}
      <ul className="list-none space-y-3 p-0">{row.questions.filter((q) => q.stage_id === stage.id).map((q) => <li key={q.id}>
        <p className="font-semibold">{q.kind === 'expected' ? '예상' : '실제'} · {q.question}</p>
        {q.answer && <p className="whitespace-pre-wrap">{q.answer}</p>}{q.reflection && <p>보완 · {q.reflection}</p>}
        <Fold title="질문 수정"><QuestionForm client={client} row={row} stage={stage} question={q} /></Fold>
      </li>)}</ul>
      <Fold title="면접 질문 추가"><QuestionForm client={client} row={row} stage={stage} /></Fold>
    </>}
  </article>
}

const External = ({ url, children }: { url: string; children: string }) => /^https?:\/\//i.test(url)
  ? <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-accent no-underline hover:underline"><Icon icon={ExternalLink} />{children}</a> : null

const ApplicationProperty = ({ icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) => (
  <div className="nr-application-property">
    <dt><Icon icon={icon} className="size-3.5 shrink-0" />{title}</dt>
    <dd>{children}</dd>
  </div>
)

const ApplicationSummary = ({ client,row,summaryId,editing=false,titleInput,actions }: ClientProps & {
  row: Detail; summaryId: string; editing?: boolean; titleInput?: RefObject<HTMLInputElement | null>; actions: ReactNode
}) => {
  const deadlineHelp = useId()
  const blank = <span className="text-muted">미기록</span>
  const submitted = Boolean(row.submitted_on || row.submission_evidence)
  return <div id={summaryId} className="nr-application-summary">
    <header className="nr-application-header">
      <div className="nr-application-titlebar">
        <div className="nr-application-title">
          <div inert={editing}><CompanyLogo client={client} row={row} /></div>
          <div className="nr-application-name">
            {editing ? <>
              <h1 className="sr-only">공고 편집</h1>
              <Input aria-label="회사명" name="company_name" required maxLength={120} defaultValue={row.company_name} />
              <Input ref={titleInput} aria-label="공고명" name="title" maxLength={160} defaultValue={row.title ?? ''} placeholder="공고명" />
            </> : <>
              <h1>{row.company_name}</h1>
              <p>{row.title || '공고명 미기록'}</p>
            </>}
          </div>
        </div>
        <div className="nr-application-title-actions">{actions}</div>
      </div>
      <dl className="nr-application-properties" aria-label="공고 속성">
        <ApplicationProperty title="상태" icon={CircleDot}>
          <ApplicationStatus status={row.status} />{row.archived_at && <span className="text-muted">보관됨</span>}
          {editing && (!submitted
            ? <Choice name="intent" label="지원 전 상태" defaultValue={row.intent} options={[['reviewing','검토 중'],['planned','지원 예정']]} />
            : <input type="hidden" name="intent" value={row.intent} />)}
        </ApplicationProperty>
        <ApplicationProperty title="마감" icon={CalendarDays}>
          {editing ? <div className="nr-application-deadline-fields">
            <Input name="deadline_on" aria-label="마감일" type="date" defaultValue={row.deadline_on ?? ''} />
            <Input name="deadline_at" aria-label="마감 일시 (한국 시간)" aria-describedby={deadlineHelp} type="datetime-local" defaultValue={localTime(row.deadline_at)} />
            <p id={deadlineHelp} className="text-xs text-muted">한국 시간 기준. 일시를 입력하면 마감일 대신 사용해요.</p>
          </div> : row.deadline_on || row.deadline_at ? displayDate(row.deadline_on,row.deadline_at) : <span className="text-muted">미정</span>}
        </ApplicationProperty>
        <ApplicationProperty title="지원일" icon={Send}>{row.submitted_on ?? blank}</ApplicationProperty>
        <ApplicationProperty title="직군" icon={BriefcaseBusiness}>
          {editing ? <Input name="role" aria-label="직군" defaultValue={row.role ?? ''} /> : row.role ?? blank}
        </ApplicationProperty>
        <ApplicationProperty title="지역" icon={MapPin}>
          {editing ? <Input name="region" aria-label="지역 (시·군)" defaultValue={row.region ?? ''} /> : row.region ?? blank}
        </ApplicationProperty>
        <ApplicationProperty title="링크" icon={Link2}>
          {editing ? <Input name="posting_url" aria-label="공고 링크" type="url" defaultValue={row.posting_url ?? ''} />
            : row.posting_url && /^https?:\/\//i.test(row.posting_url) ? <External url={row.posting_url}>공고 링크 열기</External> : blank}
        </ApplicationProperty>
      </dl>
    </header>
    <section className="nr-reading-section nr-application-overview">
      <SectionHeading title="개요" icon={Files} />
      {editing ? <Textarea name="notes" aria-label="메모" rows={3} defaultValue={row.notes ?? ''} />
        : <p className="whitespace-pre-wrap">{row.notes ?? blank}</p>}
      <div onInvalid={(event) => {
        if (!(event.target instanceof HTMLElement)) return
        const details = event.target.closest('details')
        if (details) details.open = true
      }}>
        <Fold title="비교 정보">
          {editing ? <div className="nr-application-comparison">
            <Field name="education" label="학력" defaultValue={row.education ?? ''} />
            <Field name="experience" label="경력" defaultValue={row.experience ?? ''} />
            <Field name="annual_salary_min_krw" type="number" min={0} label="예상 연봉 하한 (원)" defaultValue={row.annual_salary_min_krw ?? ''} />
            <Field name="annual_salary_max_krw" type="number" min={0} label="예상 연봉 상한 (원)" defaultValue={row.annual_salary_max_krw ?? ''} />
            <Field name="rating" type="number" min={1} max={5} label="개인 평점 (1~5)" defaultValue={row.rating ?? ''} />
            <Field name="tags" label="비고 태그 (쉼표 구분)" defaultValue={row.tags.join(', ')} />
          </div> : <dl className="nr-application-comparison">
            <div><dt>학력</dt><dd>{row.education ?? blank}</dd></div>
            <div><dt>경력</dt><dd>{row.experience ?? blank}</dd></div>
            <div><dt>예상 연봉</dt><dd>{formatMoney(row.annual_salary_min_krw,row.annual_salary_max_krw)}</dd></div>
            <div><dt>개인 평점</dt><dd>{row.rating ?? blank}</dd></div>
            <div><dt>비고 태그</dt><dd>{row.tags.join(', ') || blank}</dd></div>
          </dl>}
        </Fold>
      </div>
    </section>
  </div>
}

export const WorkspaceDetails = ({ client }: ClientProps) => {
  const { id } = useParams()
  const valid = z.uuid().safeParse(id)
  const query = useWorkspaceQuery(client,'workspace_detail',detail.nullable(),{target_id:valid.success ? valid.data : '00000000-0000-0000-0000-000000000000'})
  const row = query.data
  usePageTitle(applicationPageLabel(row?.company_name,row?.title))
  const archive = useWorkspaceMutation(() => row ? change(client,row,'set_archive',{archived:!row.archived_at}) : Promise.resolve())
  if (!row) return <article className="nr-detail nr-application-document">
    <ApplicationBreadcrumb current="공고 상세" />
    {query.isPending && <LoadingRegion label="공고 상세를 불러오는 중이에요."><div className="nr-application-header">
      <div className="nr-application-title">
        <Placeholder className="size-14 shrink-0" />
        <div className="space-y-2">
          <Placeholder className="h-7 w-36" />
          <Placeholder className="h-4 w-24" />
        </div>
      </div>
      <div className="nr-application-properties">
        {placeholderRows.map((key) => <div key={key} className="nr-application-property items-center">
          <Placeholder className="h-3 w-10" />
          <Placeholder className="h-3 w-20" />
        </div>)}
      </div>
    </div></LoadingRegion>}
    <QueryError error={query.error} retry={() => void query.refetch()} />
    {query.isSuccess && <p>공고를 찾을 수 없어요.</p>}</article>
  const submitted = Boolean(row.submitted_on || row.submission_evidence)
  return <ApplicationDetailContent key={row.id} client={client} row={row} submitted={submitted} archive={archive} refresh={query.refetch} />
}

const ApplicationDetailContent = ({ row, client, submitted, archive, refresh }: ClientProps & {
  row: Detail
  submitted: boolean
  archive: { isPending: boolean; error: unknown; mutate: () => void }
  refresh: () => Promise<{ isSuccess: boolean }>
}) => {
  const [editing,setEditing] = useState(false)
  const [saved,setSaved] = useState(false)
  const [editorVersion,setEditorVersion] = useState(0)
  const editId = useId()
  const editButton = useRef<HTMLButtonElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const restoreFocus = useRef(false)
  useLayoutEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false
      editButton.current?.focus()
    }
  },[editing])
  const closeEditor = (didSave: boolean) => {
    restoreFocus.current = true
    setEditing(false)
    setSaved(didSave)
  }
  return <article className="nr-detail nr-application-document">
    <ApplicationBreadcrumb current={row.company_name} />
    {editing ? <section className="nr-application-editor" aria-label="공고 편집">
      <Edit key={editorVersion} row={row} client={client} summaryId={editId} titleInput={titleInput} close={closeEditor} refresh={async () => {
        const result = await refresh()
        if (result.isSuccess) setEditorVersion((version) => version + 1)
      }} />
    </section> : <ApplicationSummary row={row} client={client} summaryId={editId} actions={<>
      <Button ref={editButton} size="sm" variant="secondary" aria-controls={editId} onClick={() => {
        setSaved(false)
        setEditing(true)
      }}><Icon icon={Pencil} />공고 수정</Button>
      <Button size="sm" variant="ghost" disabled={archive.isPending} onClick={() => archive.mutate()}>
        <Icon icon={row.archived_at ? ArchiveRestore : Archive} /><StableButtonLabel pending={Boolean(row.archived_at)} text="보관" pendingText="보관 해제" />
      </Button>
    </>} />}
    <p role="status" className={saved ? 'text-sm text-muted' : 'sr-only'}>{saved ? '공고 정보를 저장했어요.' : ''}</p>
    <ErrorMessage error={archive.error} />
    <section className="nr-reading-section nr-application-overview" aria-label="지원 기록">
      <div className="nr-application-edit-actions">
        <Fold title={submitted ? '지원일 수정' : '지원 기록'}><SubmissionDate client={client} row={row} /></Fold>
      </div>
    </section>
    <section className="nr-reading-section"><SectionHeading title="지원 체크리스트" icon={ClipboardCheck} />
      <ChecklistPanel client={client} row={row} items={row.checklist.filter((x) => x.section==='application')} stageId={null} section="application" />
    </section>
    <section className="nr-reading-section"><SectionHeading title="전형과 면접" icon={NotebookPen} />
      {!submitted && <p>실제 지원일을 기록하면 전형을 추가할 수 있어요.</p>}
      {row.stages.map((stage) => <StageCard key={stage.id} stage={stage} row={row} client={client} />)}
      {submitted && <Fold title="전형 추가"><StageForm client={client} row={row} /></Fold>}
      {submitted && <Fold title="최종 결과 기록"><FinalOutcome client={client} row={row} /></Fold>}
    </section>
    <SubmissionPanel client={client} row={row} />
  </article>
}
