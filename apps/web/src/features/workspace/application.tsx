import { Badge } from '@oddmash/ui/badge'
import type { BadgeProps } from '@oddmash/ui/badge'
import { Button, IconButton } from '@oddmash/ui/button'
import { EmptyState } from '@oddmash/ui/empty-state'
import { Input } from '@oddmash/ui/input'
import { Textarea } from '@oddmash/ui/textarea'
import { Select } from '@oddmash/ui/select'
import { Table } from '@oddmash/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@oddmash/ui/tabs'
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, BriefcaseBusiness, CalendarDays, ChevronRight, CircleDot, ClipboardCheck, ExternalLink, Files, Link2, MapPin, NotebookPen, Pencil, Search, Send, Trash2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Checkbox } from '@oddmash/ui/checkbox'
import { useIsMutating } from '@tanstack/react-query'
import { useDraftGuard, useLeaveGuard } from '../../app/leave-guard'
import { applicationPageLabel, usePageTitle } from '../../app/page-title'
import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  application, applicationQueries, detail, useWorkspaceQuery, useWorkspaceMutation, change, editApplication, displayDate, formatMoney,
  statusLabel, formats, activities, results, kinds, dispositions, decisionChoices,
  selection, label, readText, readNullable, readNumber, localTime, toInstant,
} from './data'
import type { Stage, Detail, Outcome, Question, Checklist, Payload } from './data'
import { Choice, ConfirmAction, ConfirmDelete, Field, Fold, FormAction, Note, SaveForm, QueryError, ErrorMessage, StableButtonLabel } from './controls'
import { Placeholder, LoadingRegion } from './loading'
import { CompanyLogo, SubmissionPanel } from './documents'
import { LinkPreviewButton } from './preview'
import { previewUrl } from './preview-url'
import { ApplicationOverview,CompanyReviewFields,CompanyReviews,parseApplicationOverview,saveCompanyReviewLinks,withoutReviewLinks } from './application-overview'

import { compileApplicationSearch,indexApplicationFields } from './application-search'
import { AddApplicationLink,ApplicationBreadcrumb,Icon,PageHeading,SectionHeading } from './presentation'

type ClientProps = { client: SupabaseClient }
const applicationStatusTones: Record<string, BadgeProps['tone']> = {
  planned:'accent', submitted:'info', in_progress:'active', waiting:'warning', offer_review:'warning',
  accepted:'success', final_fail:'danger', declined:'danger',
}
const applicationColumns = ['회사·공고','지원 조건','상태','마감']
const placeholderRows = ['first','second','third']
const ApplicationStatus = ({ status }: { status: string }) => (
  <Badge className="nr-application-status whitespace-nowrap" tone={status.endsWith('_pass') ? 'success' : applicationStatusTones[status]}>
    {statusLabel(status)}
  </Badge>
)

export const WorkspaceList = ({ client }: ClientProps) => {
  const [params,setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const [searchDraft,setSearchDraft] = useState(search)
  const [composing,setComposing] = useState(false)
  const composition = useRef(false)
  const ownSearch = useRef<string | null>(null)
  const region = params.get('region') ?? ''
  const role = params.get('role') ?? ''
  const status = params.get('status') ?? ''
  const archived = params.get('scope') === 'archived'
  const hasFilters = Boolean(searchDraft || region || role || status)
  const updateList = (values: Record<string,string>) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    for (const [key,value] of Object.entries(values)) {
      if (value) next.set(key,value)
      else next.delete(key)
    }
    return next
  },{replace:true})
  const commitSearch = (value: string) => {
    if (value === search) return
    ownSearch.current = value
    updateList({q:value})
  }
  const commitDebouncedSearch = useEffectEvent(commitSearch)
  useLayoutEffect(() => {
    if (ownSearch.current !== search) setSearchDraft(search)
    ownSearch.current = null
  },[search])
  useEffect(() => {
    if (composing || searchDraft === search) return
    const timer = window.setTimeout(() => { if (!composition.current) commitDebouncedSearch(searchDraft) },250)
    return () => window.clearTimeout(timer)
  },[composing,searchDraft,search])
  const resetFilters = () => {
    setSearchDraft('')
    updateList({q:'',region:'',role:'',status:''})
  }
  // Keep the current typed query when leaving before the debounce has elapsed.
  const listParams = new URLSearchParams(params)
  if (!composing) {
    if (searchDraft) listParams.set('q',searchDraft)
    else listParams.delete('q')
  }
  const listSearch = listParams.toString()
  const query = useWorkspaceQuery(client, 'workspace_list', z.array(application), { include_archived: archived })
  const rows = query.data ?? []
  const loading = query.isPending
  const options = (values: (string | null)[]) => [...new Set(values.filter((x): x is string => Boolean(x)))].sort()
  const index = useMemo(() => new Map(query.data?.map((row) =>
    [row.id,indexApplicationFields([row.company_name,row.title,row.region,row.role,row.education,row.experience,...row.tags])])),[query.data])
  const matchesSearch = useMemo(() => compileApplicationSearch(search),[search])
  const visible = useMemo(() => (query.data ?? []).filter((x) => matchesSearch(index.get(x.id) ?? [])
    && (!region || region === x.region) && (!role || role === x.role) && (!status || status === x.status)),
  [query.data,index,matchesSearch,region,role,status])
  const filter = (title: string, selected: string, set: (val: string) => void, values: string[], display: (value: string) => string = (value) => value) => (
    <div className="nr-list-filter">
      <Select aria-label={title} value={selected} onValueChange={set}
        options={[{ value:'', label:`${title} 전체` }, ...[...new Set([...values,...(selected ? [selected] : [])])].map((value) => ({ value, label:display(value) }))]} />
    </div>)
  const panel = <>
    <div className="nr-list-filters" role="group" aria-label="목록 검색 및 필터">
      <Input aria-label="공고 검색" leadingIcon={<Icon icon={Search} />} type="search" value={searchDraft} maxLength={120}
        onChange={(event) => setSearchDraft(event.target.value)}
        onCompositionStart={() => { composition.current = true; setComposing(true) }}
        onCompositionEnd={(event) => {
          composition.current = false
          setSearchDraft(event.currentTarget.value)
          setComposing(false)
        }}
        onKeyDown={(event) => {
          if (event.key==='Enter' && !composition.current && !event.nativeEvent.isComposing && event.keyCode!==229) {
            event.preventDefault()
            commitSearch(searchDraft)
          }
        }} placeholder="회사·공고·직군·초성 검색" />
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
      <div className="nr-table-wrap" role="region" aria-label="공고 목록" aria-busy={loading} tabIndex={0}>
        <Table className="nr-table">
          <thead><tr>
            {applicationColumns.map((name) =>
              <th key={name} scope="col" className="whitespace-nowrap">{name}</th>)}
            <th scope="col"><span className="sr-only">상세</span></th>
          </tr></thead>
          <tbody>{loading ? placeholderRows.map((key) => <tr key={key} aria-hidden="true" className="nr-application-placeholder-row">
            <td className="min-w-36">
              <Placeholder className="h-3 w-24" />
              <Placeholder className="mt-1.5 h-2.5 w-20" />
              <Placeholder className="mt-1.5 h-2.5 w-20" />
              <Placeholder className="nr-mobile-application-meta mt-1.5 h-3 w-28" />
            </td>
            {applicationColumns.slice(1).map((name) => <td key={name}><Placeholder className="h-3 w-10" /></td>)}
            <td className="nr-row-chevron" />
          </tr>) : visible.map((row) => <tr key={row.id} className="nr-application-row">
            <th scope="row" className="nr-application-identity">
              <Link className="nr-company-link" to={`/applications/${row.id}`} state={{listSearch}}>{row.company_name}</Link>
              {row.title && <span className="block font-medium text-muted">{row.title}</span>}
              {(row.role || row.region) && <span className="block text-xs font-medium text-muted">{[row.role,row.region].filter(Boolean).join(' · ')}</span>}
              <span className="nr-mobile-application-meta">
                <ApplicationStatus status={row.status} />
                <span className="text-muted">마감 {displayDate(row.deadline_on,row.deadline_at)}</span>
              </span>
            </th>
            <td className="nr-application-requirements">
              {row.experience || row.education || row.tags.length ? <>
                {row.experience && <span><span className="text-muted">경력</span> {row.experience}</span>}
                {row.education && <span><span className="text-muted">학력</span> {row.education}</span>}
                {row.tags.length > 0 && <span className="text-xs text-muted">{'태그 ' + row.tags.join(' · ')}</span>}
              </> : <span className="text-muted">미기록</span>}
            </td>
            <td><ApplicationStatus status={row.status} /></td>
            <td className="tabular-nums">{displayDate(row.deadline_on,row.deadline_at)}</td>
            <td className="nr-row-chevron"><Icon icon={ChevronRight} /></td>
          </tr>)}</tbody>
        </Table>
      </div>
    </>}
  </>

  return <section className="nr-application-list nr-workspace-page">
    <PageHeading title="공고" action={<div className="nr-workspace-actions"><Link className="nr-secondary-link" to="/applications/import" state={{listSearch}}>일괄 가져오기</Link><AddApplicationLink listSearch={listSearch} /></div>} />
    <Tabs value={archived ? 'archived' : 'active'} onValueChange={(value) => updateList({scope:value === 'archived' ? 'archived' : '',region:'',role:'',status:''})}>
      <div className="nr-application-toolbar">
        <TabsList aria-label="공고 범위">
          <TabsTrigger value="active"><Icon icon={Files} />공고 목록</TabsTrigger>
          <TabsTrigger value="archived"><Icon icon={Archive} />보관함</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="active" className="space-y-4">{!archived && panel}</TabsContent>
      <TabsContent value="archived" className="space-y-4">{archived && panel}</TabsContent>
    </Tabs>
  </section>
}

const Edit = ({ row, client, refresh, close, summaryId, comparisonOpen, onComparisonToggle, labels, orders, deletions, initialField }: ClientProps & {
  row: Detail; labels: Record<string,string>; orders: ChecklistOrders; deletions: string[]; initialField: string; summaryId: string; comparisonOpen: boolean; onComparisonToggle: (open: boolean) => void; refresh: () => Promise<void>; close: (saved: boolean) => void
}) => {
  const [draftBase] = useState(row)
  const mutation = useWorkspaceMutation(({ fields, date, form }: { fields: Payload; date: string | null; form: FormData }) => {
    const edits = Object.entries(labels).filter(([id]) => !deletions.includes(id)).map(([id,label]) => ({id,label:label.trim()}))
    if (edits.some(({label}) => !label)) throw new Error('체크리스트 이름을 입력하세요.')
    if (draftBase.submitted_on && !date) throw new Error('지원일을 입력하세요.')
    return editApplication(client,draftBase,{...fields,notes:saveCompanyReviewLinks(readNullable(form,'notes'),form)},date===draftBase.submitted_on ? null : date,edits,Object.values(orders),deletions)
  },[...applicationQueries,'workspace_documents'])
  return <SaveForm pending={mutation.isPending} showSubmit={false} onSubmit={async (form) => {
    const time = readText(form,'deadline_at')
    await mutation.mutateAsync({ form,date:readNullable(form,'submitted_on'), fields:{
      company_name: readText(form,'company_name'), title: readNullable(form,'title'), posting_url: readNullable(form,'posting_url'),
      role: readNullable(form,'role'), region: readNullable(form,'region'), education: readNullable(form,'education'), experience: readNullable(form,'experience'),
      annual_salary_min_krw: readNumber(form,'annual_salary_min_krw'), annual_salary_max_krw: readNumber(form,'annual_salary_max_krw'),
      rating: readNumber(form,'rating'), intent: readText(form,'intent'),
      deadline_on: time ? null : readNullable(form,'deadline_on'), deadline_at: time === localTime(draftBase.deadline_at) ? draftBase.deadline_at : toInstant(time),
      tags: readText(form,'tags').split(',').map((value) => value.trim()).filter(Boolean),
    } })
    close(true)
  }}>
    <ApplicationSummary row={draftBase} client={client} summaryId={summaryId} editing initialField={initialField}
      comparisonOpen={comparisonOpen} onComparisonToggle={onComparisonToggle}
      actions={<span className="text-sm font-medium text-muted">공고 편집 중</span>} />
    <footer className="nr-editor-action-bar" aria-label="공고 편집 저장">
      <div className="nr-editor-action-content">
        {mutation.error && <div className="nr-editor-action-error">
          <ErrorMessage error={mutation.error} />
          <Button type="button" size="sm" variant="ghost" onClick={() => void refresh()}>입력을 버리고 최신 기록 불러오기</Button>
        </div>}
        <p className="nr-editor-action-scope">공고 정보와 체크리스트를 함께 저장해요.</p>
        <div className="nr-editor-action-buttons">
          <Button type="button" size="sm" variant="secondary" disabled={mutation.isPending} onClick={() => close(false)}>취소</Button>
          <Button type="submit" size="sm" disabled={mutation.isPending}><StableButtonLabel pending={mutation.isPending} text="변경 저장" /></Button>
        </div>
      </div>
    </footer>
  </SaveForm>
}

const FinalOutcome = ({ row, client, onSaved }: ClientProps & { row: Detail; onSaved: () => void }) => {
  const mutation = useWorkspaceMutation((payload: Payload) => change(client,row,'set_outcome',payload))
  const existing: Outcome | null = row.outcome
  return <SaveForm pending={mutation.isPending} error={mutation.error} text="결과 저장" onSaved={onSaved} onSubmit={(form) => mutation.mutateAsync(Object.fromEntries(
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

type ChecklistOrders = Record<string,string[]>
type ChecklistEditor = {
  labels: Record<string,string>
  orders: ChecklistOrders
  deletions: string[]
  toggleDeletion: (id: string) => void
  pending: boolean
  setLabel: (item: Checklist, value: string) => void
  setOrder: (group: string, initial: string[], next: string[]) => void
}

const FitInput = ({ value: controlledValue, defaultValue, className = '', onValueChange, ...props }: ComponentProps<typeof Input> & {
  onValueChange?: (value: string) => void
}) => {
  const [value,setValue] = useState(String(defaultValue ?? ''))
  const [compositionValue,setCompositionValue] = useState<string | null>(null)
  const composing = useRef(false)
  const display = String(controlledValue ?? value)
  const commit = (text: string) => {
    if (controlledValue===undefined) setValue(text)
    onValueChange?.(text)
  }
  return <span className={`nr-fit-input ${className}`} data-content={display || props.placeholder || ' '}>
    <Input {...props} defaultValue={defaultValue} value={controlledValue===undefined ? undefined : compositionValue ?? controlledValue}
      onCompositionStart={(event) => {
        composing.current = true
        if (controlledValue!==undefined) setCompositionValue(event.currentTarget.value)
      }}
      onCompositionEnd={(event) => {
        composing.current = false
        setCompositionValue(null)
        commit(event.currentTarget.value)
      }}
      onChange={(event) => {
        const text = event.currentTarget.value
        if (composing.current) {
          if (controlledValue!==undefined) setCompositionValue(text)
          return
        }
        commit(text)
      }} />
  </span>
}

const ChecklistPanel = ({ client,row,items,stageId,section,editor }: ClientProps & {
  row: Detail; items: Checklist[]; stageId: string | null; section: string; editor?: ChecklistEditor
}) => {
  const mutation = useWorkspaceMutation(({ op,payload }: { op: string; payload: Payload }) => change(client,row,op,payload),['workspace_detail'])
  const save = (payload: Payload) => mutation.mutateAsync({ op:'save_checklist',payload })
  const group = `${section}:${stageId ?? 'application'}`
  const draftOrder = editor?.orders[group]
  const byId = new Map(items.map((item) => [item.id,item]))
  const ordered = draftOrder?.length===items.length && draftOrder.every((id) => byId.has(id))
    ? draftOrder.flatMap((id) => byId.get(id) ?? []) : items
  const [announcement,setAnnouncement] = useState('')
  const movedButton = useRef<HTMLButtonElement>(null)
  const deletionFocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (deletionFocus.current) {
      document.getElementById(deletionFocus.current)?.focus({preventScroll:true})
      deletionFocus.current = null
    }
  },[editor?.deletions])
  useLayoutEffect(() => {
    if (movedButton.current) {
      movedButton.current.focus({preventScroll:true})
      movedButton.current = null
    }
  },[draftOrder])
  const move = (index: number, direction: -1 | 1, button: HTMLButtonElement) => {
    const target = index+direction
    if (!editor || editor.pending || target<0 || target>=ordered.length) return
    const next = ordered.map((item) => item.id)
    const moving = ordered[index]
    next[index] = next[target]
    next[target] = moving.id
    movedButton.current = button
    editor.setOrder(group,items.map((item) => item.id),next)
    setAnnouncement(`${editor.labels[moving.id]?.trim() || moving.label} · ${ordered.length}개 중 ${target+1}번째`)
  }
  const add = !editor && <FormAction label="항목 추가" title="체크리스트 항목 추가" addIcon success="체크리스트에 추가했어요.">
    {(onSaved) => <SaveForm pending={mutation.isPending} error={mutation.error} text="항목 추가" onSaved={onSaved}
      onSubmit={(form) => save({ label:readText(form,'label'),stage_id:stageId,section })}>
      <Field name="label" label="새 체크리스트 항목" required maxLength={160} />
    </SaveForm>}
  </FormAction>
  return <div className="space-y-3">
    {stageId === null ? <SectionHeading title="지원 체크리스트" icon={ClipboardCheck} action={add} /> :
      add && <div className="flex justify-end">{add}</div>}
    {editor && <span className="sr-only" aria-live="polite">{announcement}</span>}
    {items.length > 0 && <ol className="m-0 list-none space-y-2 p-0">
      {ordered.map((item,index) => editor?.deletions.includes(item.id) ?
        <li className="nr-checklist-row" key={item.id}>
          <span className="text-sm text-muted"><s>{editor.labels[item.id] ?? item.label}</s> · 삭제 예정</span>
          <Button type="button" size="sm" variant="ghost" disabled={editor.pending}
            id={`checklist-delete-${item.id}`} onClick={() => {
              deletionFocus.current = `checklist-delete-${item.id}`
              editor.toggleDeletion(item.id)
            }}>되돌리기</Button>
        </li> : <li className="nr-checklist-row" key={item.id}>
        {editor ? <div className="nr-checklist-label">
          <Checkbox aria-label={item.label} checked={item.checked} disabled />
          <FitInput aria-label={`${item.label} 이름`} value={editor.labels[item.id] ?? item.label}
            required maxLength={160} disabled={editor.pending} onValueChange={(value) => editor.setLabel(item,value)} />
        </div> : <label className="nr-checklist-label"><Checkbox checked={item.checked} disabled={mutation.isPending}
          onChange={(event) => void save({ id:item.id,checked:event.target.checked }).catch(() => undefined)} /><span>{item.label}</span></label>}
        {editor && <div className="nr-checklist-actions">{items.length>1 && <>
          <IconButton className="nr-checklist-move" type="button" size="sm" variant="ghost" disabled={editor.pending}
            aria-label={`${editor.labels[item.id]?.trim() || item.label} 위로 이동`} aria-disabled={index===0}
            onClick={(event) => move(index,-1,event.currentTarget)}><Icon icon={ArrowUp} /></IconButton>
          <IconButton className="nr-checklist-move" type="button" size="sm" variant="ghost" disabled={editor.pending}
            aria-label={`${editor.labels[item.id]?.trim() || item.label} 아래로 이동`} aria-disabled={index===ordered.length-1}
            onClick={(event) => move(index,1,event.currentTarget)}><Icon icon={ArrowDown} /></IconButton>
        </>}
          <IconButton className="nr-checklist-move nr-destructive" type="button" size="sm" variant="ghost"
            id={`checklist-delete-${item.id}`} disabled={editor.pending} aria-label={`${editor.labels[item.id]?.trim() || item.label} 삭제 예약`}
            onClick={() => {
              deletionFocus.current = `checklist-delete-${item.id}`
              editor.toggleDeletion(item.id)
              setAnnouncement(`${item.label} · 저장하면 삭제돼요.`)
            }}><Icon icon={Trash2} /></IconButton>
        </div>}
      </li>)}
    </ol>}
    {mutation.variables?.payload.id && <ErrorMessage error={mutation.error} />}
  </div>
}
const StageForm = ({ client,row,stage,onSaved }: ClientProps & { row: Detail; stage?: Stage; onSaved: () => void }) => {
  const mutation = useWorkspaceMutation((payload: Payload) => change(client,row,'save_stage',payload))
  return <SaveForm pending={mutation.isPending} error={mutation.error} text={stage ? '전형 저장' : '전형 추가'} onSaved={onSaved} onSubmit={(form) => {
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
  </SaveForm>
}

const QuestionForm = ({ client,row,stage,question,onSaved }: ClientProps & { row: Detail; stage: Stage; question?: Question; onSaved: () => void }) => {
  const mutation = useWorkspaceMutation(({ op,payload }: { op: string; payload: Payload }) => change(client,row,op,payload),['workspace_detail'])
  return <SaveForm pending={mutation.isPending} error={mutation.error} text={question ? '질문 저장' : '질문 추가'} onSaved={onSaved} after={question &&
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

const StageCard = ({ stage,row,client,editor }: ClientProps & { stage: Stage; row: Detail; editor?: ChecklistEditor }) => {
  const cancel = useWorkspaceMutation(() => change(client,row,'cancel_stage',{id:stage.id}))
  const interview = stage.kind.startsWith('interview') || stage.kind === 'final_interview'
  return <article className="nr-stage space-y-3">
    <h3 className="text-base font-semibold">{stage.label ?? kinds[stage.kind]} {stage.attempt_no > 1 && `· 시도 ${stage.attempt_no}`}</h3>
    <p className="text-sm text-muted">{displayDate(stage.planned_on,stage.starts_at)}{stage.ends_at && ` ~ ${displayDate(null,stage.ends_at)}`} · {label(formats,stage.format)} · {label(activities,stage.activity)}{stage.result && ` · ${label(results,stage.result)}`}</p>
    {stage.venue && <p>{stage.venue}</p>}{stage.join_url && <External url={stage.join_url}>접속 링크</External>}
    {stage.notes && <p className="whitespace-pre-wrap">{stage.notes}</p>}
    {!editor && <FormAction label="전형 수정" success="전형을 저장했어요.">{(onSaved) => <StageForm client={client} row={row} stage={stage} onSaved={onSaved} />}</FormAction>}
    {stage.activity === 'canceled' ? <Button size="sm" variant="ghost" disabled>전형 취소됨</Button> : !editor && !stage.result &&
      <ConfirmAction label="전형 취소" title="이 전형을 취소할까요?" detail={stage.label ?? kinds[stage.kind]}
        confirmLabel="전형 취소" disabled={cancel.isPending} onConfirm={() => cancel.mutate()} />}
    <ErrorMessage error={cancel.error} />
    {interview && <>
      {[['prepare','면접 준비'],['reflect','면접 후']].map(([section,title]) => <Fold key={section} title={title}>
        <ChecklistPanel client={client} row={row} items={row.checklist.filter((x) => x.stage_id===stage.id && x.section===section)} stageId={stage.id} section={section} editor={editor} />
      </Fold>)}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">면접 질문</h4>
        {!editor && <FormAction label="질문 추가" title="면접 질문 추가" addIcon success="질문을 추가했어요.">
          {(onSaved) => <QuestionForm client={client} row={row} stage={stage} onSaved={onSaved} />}
        </FormAction>}
      </div>
      <ul className="list-none space-y-3 p-0">{row.questions.filter((q) => q.stage_id === stage.id).map((q) => <li key={q.id}>
        <p className="font-semibold">{q.kind === 'expected' ? '예상' : '실제'} · {q.question}</p>
        {q.answer && <p className="whitespace-pre-wrap">{q.answer}</p>}{q.reflection && <p>보완 · {q.reflection}</p>}
        {!editor && <FormAction label="질문 수정" success="질문을 저장했어요.">{(onSaved) => <QuestionForm client={client} row={row} stage={stage} question={q} onSaved={onSaved} />}</FormAction>}
      </li>)}</ul>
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

const InlineField = ({ label, active, activate, display, children }: {
  label: string; active: boolean; activate: () => void; display: ReactNode; children: ReactNode
}) => {
  const inputGroup=useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (active) inputGroup.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, [role="combobox"]')?.focus()
  },[active])
  return <div className="nr-inline-field">
    {!active && <div className="nr-inline-display">
      <div className="min-w-0">{display}</div>
      <button type="button" className="nr-inline-edit-button" aria-label={`${label} 수정`} onClick={activate}>
        <Icon icon={Pencil} />
      </button>
    </div>}
    <div className="nr-inline-input" ref={inputGroup} hidden={!active} onInvalid={(event) => {
      if (event.target instanceof HTMLElement) {
        const details=event.target.closest('details')
        if (details) details.open=true
      }
      activate()
    }}>{children}</div>
  </div>
}

const ApplicationSummary = ({ client,row,summaryId,editing=false,initialField='공고명',dateAction,actions,children,comparisonOpen,onComparisonToggle }: ClientProps & {
  row: Detail; summaryId: string; editing?: boolean; initialField?: string; dateAction?: ReactNode; actions: ReactNode; children?: ReactNode; comparisonOpen: boolean; onComparisonToggle: (open: boolean) => void
}) => {
  const deadlineHelp = useId()
  const [activeField,setActiveField] = useState(initialField)
  const [draft,setDraft] = useState<FormData>()
  const blank = <span className="text-muted">미기록</span>
  const submitted = Boolean(row.submitted_on || row.submission_evidence)
  const textValue = (name: string, original?: string | null) => draft ? readNullable(draft,name) : original ?? null
  const numberValue = (name: string, original: number | null) => draft ? readNumber(draft,name) : original
  const field = (label: string, display: ReactNode, input: ReactNode) => editing
    ? <InlineField label={label} active={activeField===label} activate={() => setActiveField(label)} display={display}>{input}</InlineField>
    : display
  const companyName=textValue('company_name',row.company_name)
  const title=textValue('title',row.title)
  const deadlineOn=textValue('deadline_on',row.deadline_on)
  const deadlineAt=draft ? toInstant(readText(draft,'deadline_at')) : row.deadline_at
  const postingLink = previewUrl(textValue('posting_url',row.posting_url))
  const intent=textValue('intent',row.intent)
  const checklistLabels = row.checklist.filter((item) => item.section==='application').map((item) => item.label)
  const overview = parseApplicationOverview(textValue('notes',row.notes),checklistLabels)
  const initialReviews = editing ? parseApplicationOverview(row.notes,checklistLabels).reviews : overview.reviews
  const updateDraft = (element: HTMLElement) => {
    const form=element.closest('form')
    if (form) setDraft(new FormData(form))
  }
  const requirements = <section className="nr-reading-section" aria-label="지원 조건">
    <SectionHeading title="지원 조건" icon={ClipboardCheck} />
    <dl className="nr-application-comparison">
      <div><dt>학력</dt><dd>{field('학력',textValue('education',row.education) ?? blank,
        <Input name="education" aria-label="학력" defaultValue={row.education ?? ''} />)}</dd></div>
      <div><dt>경력</dt><dd>{field('경력',textValue('experience',row.experience) ?? blank,
        <Input name="experience" aria-label="경력" defaultValue={row.experience ?? ''} />)}</dd></div>
    </dl>
  </section>
  return <div id={summaryId} className="nr-application-summary"
    onChange={editing ? (event) => { if (!(event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing)) updateDraft(event.currentTarget) } : undefined}
    onCompositionEnd={editing ? (event) => updateDraft(event.currentTarget) : undefined}>
    <header className="nr-application-header">
      <div className="nr-application-titlebar">
        <div className="nr-application-title">
          <div inert={editing}><CompanyLogo client={client} row={row} /></div>
          <div className="nr-application-name">
            {editing && activeField==='회사명' && <h1 className="sr-only">공고 편집</h1>}
            {field('회사명',<h1>{companyName || '회사명 미기록'}</h1>,
              <FitInput className="nr-fit-company" aria-label="회사명" name="company_name" required maxLength={120} defaultValue={row.company_name} />)}
            {field('공고명',<p>{title || '공고명 미기록'}</p>,
              <FitInput className="nr-fit-title" aria-label="공고명" name="title" maxLength={160} defaultValue={row.title ?? ''} placeholder="공고명" />)}
          </div>
        </div>
        <div className="nr-application-title-actions">{actions}</div>
      </div>
      <dl className="nr-application-properties" aria-label="공고 속성">
        <ApplicationProperty title="상태" icon={CircleDot}>
          {submitted ? <><ApplicationStatus status={row.status} />
            {editing && <input type="hidden" name="intent" value={row.intent} />}</> : field('지원 전 상태',
            <ApplicationStatus status={draft ? intent ?? row.status : row.status} />,
            <Choice name="intent" label="지원 전 상태" defaultValue={row.intent} options={[['reviewing','검토 중'],['planned','지원 예정']]} />)}
          {row.archived_at && <span className="text-muted">보관됨</span>}
        </ApplicationProperty>
        <ApplicationProperty title="마감" icon={CalendarDays}>
          {field('마감',deadlineOn || deadlineAt ? displayDate(deadlineAt ? null : deadlineOn,deadlineAt) : <span className="text-muted">미정</span>,
            <div className="nr-application-deadline-fields">
              <Input name="deadline_on" aria-label="마감일" type="date" defaultValue={row.deadline_on ?? ''} />
              <Input name="deadline_at" aria-label="마감 일시 (한국 시간)" aria-describedby={deadlineHelp} type="datetime-local" defaultValue={localTime(row.deadline_at)} />
              <p id={deadlineHelp} className="text-xs text-muted">마감 일시가 우선이에요.</p>
            </div>)}
        </ApplicationProperty>
        <ApplicationProperty title="지원일" icon={Send}>
          {field('지원일',textValue('submitted_on',row.submitted_on) ?? dateAction ?? blank,
            <Input className="nr-submission-date-input" name="submitted_on" aria-label="지원일" type="date"
              defaultValue={row.submitted_on ?? ''} required={Boolean(row.submitted_on)} />)}
        </ApplicationProperty>
        <ApplicationProperty title="직군" icon={BriefcaseBusiness}>
          {field('직군',textValue('role',row.role) ?? blank,<FitInput name="role" aria-label="직군" defaultValue={row.role ?? ''} />)}
        </ApplicationProperty>
        <ApplicationProperty title="지역" icon={MapPin}>
          {field('지역',textValue('region',row.region) ?? blank,<FitInput name="region" aria-label="지역 (시·군)" defaultValue={row.region ?? ''} />)}
        </ApplicationProperty>
        <ApplicationProperty title="링크" icon={Link2}>
          {field('공고 링크',postingLink ? <LinkPreviewButton url={postingLink} label="공고 링크 열기" title={`${row.company_name} 공고 원문`} /> : blank,
            <FitInput name="posting_url" aria-label="공고 링크" type="url" defaultValue={row.posting_url ?? ''} />)}
        </ApplicationProperty>
      </dl>
    </header>
    {(!submitted || editing) && requirements}
    {children}
    {submitted && !editing && requirements}
    <section className="nr-reading-section nr-application-overview" aria-label="개요">
      <SectionHeading title="개요" icon={Files} />
      {field('메모',<ApplicationOverview overview={overview} />,
        <Textarea name="notes" aria-label="메모" rows={4} defaultValue={withoutReviewLinks(row.notes)} />)}
      {overview.imported && <Fold title="Notion에서 이관한 기록">
        <pre className="whitespace-pre-wrap break-words font-sans text-sm">{overview.imported}</pre>
      </Fold>}
      <Fold title="연봉과 평가" open={comparisonOpen} onToggle={onComparisonToggle}>
        <dl className="nr-application-comparison">
          <div><dt>예상 연봉</dt><dd>{field('예상 연봉',
            formatMoney(numberValue('annual_salary_min_krw',row.annual_salary_min_krw),numberValue('annual_salary_max_krw',row.annual_salary_max_krw)),
            <div className="space-y-2">
              <Field name="annual_salary_min_krw" type="number" min={0} label="예상 연봉 하한 (원)" defaultValue={row.annual_salary_min_krw ?? ''} />
              <Field name="annual_salary_max_krw" type="number" min={0} label="예상 연봉 상한 (원)" defaultValue={row.annual_salary_max_krw ?? ''} />
            </div>)}</dd></div>
          <div><dt>개인 평점</dt><dd>{field('개인 평점',numberValue('rating',row.rating) ?? blank,
            <Input name="rating" type="number" min={1} max={5} aria-label="개인 평점 (1~5)" defaultValue={row.rating ?? ''} />)}</dd></div>
          <div><dt>비고 태그</dt><dd>{field('비고 태그',textValue('tags',row.tags.join(', ')) || blank,
            <Input name="tags" aria-label="비고 태그 (쉼표 구분)" defaultValue={row.tags.join(', ')} />)}</dd></div>
        </dl>
      </Fold>
      {editing ? <CompanyReviewFields reviews={initialReviews} /> : <Fold title="회사 리뷰 보기">
        <CompanyReviews companyName={row.company_name} reviews={overview.reviews} />
      </Fold>}
    </section>
  </div>
}

export const WorkspaceDetails = ({ client }: ClientProps) => {
  const { id } = useParams()
  const valid = z.uuid().safeParse(id)
  const query = useWorkspaceQuery(client,'workspace_detail',detail.nullable(),{target_id:valid.success ? valid.data : undefined},{enabled:valid.success})
  const row = query.data
  usePageTitle(applicationPageLabel(row?.company_name,row?.title))
  const archive = useWorkspaceMutation(() => row ? change(client,row,'set_archive',{archived:!row.archived_at}) : Promise.resolve())
  if (!row) return <article className="nr-detail nr-application-document">
    <ApplicationBreadcrumb current="공고 상세" />
    {valid.success && query.isPending && <LoadingRegion label="공고 상세를 불러오는 중이에요.">
      <div className="nr-application-summary">
        <div className="nr-application-header">
          <div className="nr-application-titlebar">
            <div className="nr-application-title">
              <Placeholder className="size-14 shrink-0" />
              <div className="nr-application-name space-y-2">
                <Placeholder className="h-8 w-36 max-w-full" /><Placeholder className="h-5 w-24 max-w-full" />
              </div>
            </div>
            <div className="nr-application-title-actions">
              <Placeholder className="h-8 w-28" /><Placeholder className="h-8 w-24" /><Placeholder className="h-8 w-16" />
            </div>
          </div>
          <div className="nr-application-properties">
            {['status','deadline','submitted','role','region','link'].map(key => <div key={key} className="nr-application-property items-center">
              <Placeholder className="h-3 w-12" /><Placeholder className="h-4 w-20 max-w-full" />
            </div>)}
          </div>
        </div>
        <div className="nr-reading-section nr-application-overview">
          <Placeholder className="h-5 w-16" /><Placeholder className="h-4 w-52 max-w-full" />
          <Placeholder className="h-6 w-24" />
        </div>
        <div className="nr-reading-section">
          <Placeholder className="h-5 w-20" /><Placeholder className="h-8 w-full" /><Placeholder className="h-8 w-full" />
        </div>
      </div>
    </LoadingRegion>}
    <QueryError error={query.error} retry={() => void query.refetch()} />
    {(!valid.success || query.isSuccess) && <p>공고를 찾을 수 없어요.</p>}</article>
  const submitted = Boolean(row.submitted_on || row.submission_evidence)
  return <ApplicationDetailContent key={row.id} client={client} row={row} submitted={submitted} archive={archive} refresh={query.refetch} />
}

const ApplicationDetailContent = ({ row, client, submitted, archive, refresh }: ClientProps & {
  row: Detail
  submitted: boolean
  archive: { isPending: boolean; error: unknown; mutate: () => void }
  refresh: () => Promise<{ isSuccess: boolean }>
}) => {
  const [comparisonOpen,setComparisonOpen] = useState(false)
  const [editing,setEditing] = useState(false)
  const [initialField,setInitialField] = useState('공고명')
  const [labels,setLabels] = useState<Record<string,string>>({})
  const [orders,setOrders] = useState<ChecklistOrders>({})
  const [deletions,setDeletions] = useState<string[]>([])
  const pending = useIsMutating() > 0
  useDraftGuard(editing && (Object.keys(labels).length > 0 || Object.keys(orders).length > 0 || deletions.length > 0))
  const checklistEditor: ChecklistEditor | undefined = editing ? {labels,orders,deletions,pending,toggleDeletion:(id) => {
    setDeletions(previous => previous.includes(id) ? previous.filter(item => item!==id) : [...previous,id])
  },setOrder:(group,initial,next) => {
    setOrders((previous) => {
      const draft = {...previous}
      if (initial.every((id,index) => id===next[index])) delete draft[group]
      else draft[group] = next
      return draft
    })
  },setLabel:(item: Checklist,value: string) => setLabels((previous) => {
    const next = {...previous}
    if (value===item.label) delete next[item.id]
    else next[item.id] = value
    return next
  })} : undefined
  const [saved,setSaved] = useState(false)
  const [editorVersion,setEditorVersion] = useState(0)
  const editId = useId()
  const editButton = useRef<HTMLButtonElement>(null)
  const dateButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const returnToSubmission = (useLocation().state as { returnToSubmission?: boolean } | null)?.returnToSubmission === true
  useLayoutEffect(() => {
    if (returnToSubmission) {
      const section = document.getElementById('application-submission')
      section?.focus({preventScroll:true})
      section?.scrollIntoView({block:'start'})
    }
  },[returnToSubmission])
  useLayoutEffect(() => {
    if (!editing && restoreFocus.current) {
      restoreFocus.current = false
      const focusTarget = initialField === '지원일' ? dateButton.current ?? editButton.current : editButton.current
      focusTarget?.focus({preventScroll:true})
      focusTarget?.scrollIntoView({block:'nearest'})
    }
  },[editing,initialField])
  const { requestDiscard } = useLeaveGuard()
  const beginEdit = (field: string) => requestDiscard(() => {
    setInitialField(field)
    setSaved(false)
    setEditing(true)
  })
  const closeEditor = (didSave: boolean) => {
    restoreFocus.current = true
    setEditing(false)
    setLabels({})
    setOrders({})
    setDeletions([])
    setSaved(didSave)
  }
  const checklist = <section className="nr-reading-section" aria-label="지원 체크리스트">
    <ChecklistPanel client={client} row={row} items={row.checklist.filter((item) => item.section === 'application')}
      stageId={null} section="application" editor={checklistEditor} />
  </section>
  const submissions = <SubmissionPanel client={client} row={row} readOnly={editing} />
  const stages = (submitted || row.stages.length > 0) && <section className="nr-reading-section" aria-label="전형과 면접">
    <SectionHeading title="전형과 면접" icon={NotebookPen} action={submitted && !editing &&
      <div className="flex flex-wrap gap-2">
        <FormAction label="전형 추가" addIcon success="전형을 추가했어요.">
          {(onSaved) => <StageForm client={client} row={row} onSaved={onSaved} />}
        </FormAction>
        <FormAction label="최종 결과 기록" success="최종 결과를 저장했어요.">
          {(onSaved) => <FinalOutcome client={client} row={row} onSaved={onSaved} />}
        </FormAction>
      </div>} />
    {row.next_stage && <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <strong>다음 전형</strong><span>{row.next_stage.label ?? kinds[row.next_stage.kind]}</span>
      <span className="tabular-nums text-muted">{displayDate(row.next_stage.planned_on,row.next_stage.starts_at)}</span>
    </p>}
    {row.stages.map((stage) => <StageCard key={stage.id} stage={stage} row={row} client={client} editor={checklistEditor} />)}
  </section>
  const workSections = submitted ? <>{stages}{submissions}{checklist}</> : <>{checklist}{submissions}{stages}</>
  return <article className="nr-detail nr-application-document" data-editing={editing || undefined}>
    <ApplicationBreadcrumb current={row.company_name} />
    {editing ? <section className="nr-application-editor" aria-label="공고 편집">
      <Edit key={editorVersion} row={row} client={client} labels={labels} orders={orders} deletions={deletions} initialField={initialField} summaryId={editId} comparisonOpen={comparisonOpen} onComparisonToggle={setComparisonOpen} close={closeEditor} refresh={async () => {
        const result = await refresh()
        if (result.isSuccess) { setLabels({}); setOrders({}); setDeletions([]); setEditorVersion((version) => version + 1) }
      }} />
    </section> : <ApplicationSummary row={row} client={client} summaryId={editId} comparisonOpen={comparisonOpen} onComparisonToggle={setComparisonOpen}
      dateAction={<Button ref={dateButton} size="sm" variant="secondary" disabled={pending} onClick={() => beginEdit('지원일')}>지원일 입력</Button>}
      actions={<>
      <Button size="sm" variant="ghost" onClick={() => document.getElementById('application-submission')?.focus()}>
        <Icon icon={Files} />제출 자료로 이동
      </Button>
      <Button ref={editButton} size="sm" variant="secondary" aria-controls={editId} disabled={pending} onClick={() => beginEdit('공고명')}><Icon icon={Pencil} />공고 수정</Button>
      <Button size="sm" variant="ghost" disabled={archive.isPending} onClick={() => archive.mutate()}>
        <Icon icon={row.archived_at ? ArchiveRestore : Archive} /><StableButtonLabel pending={Boolean(row.archived_at)} text="보관" pendingText="보관 해제" />
      </Button>
    </>}>{workSections}</ApplicationSummary>}
    <p role="status" className={saved ? 'text-sm text-muted' : 'sr-only'}>{saved ? '공고 정보를 저장했어요.' : ''}</p>
    <ErrorMessage error={archive.error} />
    {editing && workSections}
  </article>
}
