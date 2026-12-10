import { Button } from '@oddmash/ui/button'
import { addDays, startOfWeek,format } from 'date-fns'
import { TZDate } from '@date-fns/tz'
import { ArrowUpRight, CalendarDays, ChartPie, ChevronLeft, ChevronRight, Clock3, ListFilter, Timer, Video } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agenda, displayDate, insights, kinds,seoul,today,useWorkspaceQuery } from './data'
import type { Counts } from './data'
import { Field,QueryMessage } from './controls'
import { AddApplicationLink,Icon,PageHeading,SectionHeading } from './presentation'
import { OutcomeRing, decidedOutcome } from './outcome-ring'

const getMonday = () => startOfWeek(TZDate.tz(seoul),{weekStartsOn:1})
const iso = (day: Date) => format(day,'yyyy-MM-dd')
const short = (day: Date) => format(day,'MM.dd')
const weekday = ['월','화','수','목','금','토','일']

export const Dashboard = ({ client }: { client: SupabaseClient }) => {
  const [monday,setMonday] = useState<Date>(getMonday)
  const query = useWorkspaceQuery(client,'workspace_agenda',agenda,{monday:iso(monday)})
  const days = Array.from({length:7},(_,i) => addDays(monday,i))
  return <section className="space-y-7">
    <PageHeading title="홈" description="이번 주 마감과 전형 일정을 확인하세요." action={<AddApplicationLink />} />
    <section className="nr-panel overflow-hidden">
      <div className="border-b border-line px-4 py-3 sm:px-5">
        <SectionHeading title="주간 일정" icon={CalendarDays} action={<div className="flex items-center gap-2">
          <span className="hidden text-sm tabular-nums text-muted sm:inline">{short(monday)} – {short(days[6])}</span>
          <button className="nr-icon-button" type="button" aria-label="이전 주" title="이전 주" onClick={() => setMonday(addDays(monday,-7))}><Icon icon={ChevronLeft} /></button>
          <Button onClick={() => setMonday(getMonday())}>이번 주</Button>
          <button className="nr-icon-button" type="button" aria-label="다음 주" title="다음 주" onClick={() => setMonday(addDays(monday,7))}><Icon icon={ChevronRight} /></button>
        </div>} />
      </div>
      {!query.data && <div className="p-4 sm:p-5"><QueryMessage pending={query.isPending} error={query.error} retry={() => void query.refetch()} /></div>}
      {query.data && <ol aria-label="요일별 일정" className="m-0 grid list-none gap-px bg-line p-0 lg:grid-cols-7">
        {days.map((day,i) => {
          const date = iso(day)
          const events = query.data.events.filter((x) => x.event_on===date)
          const current = date === today()
          return <li key={date} className={`min-w-0 space-y-2 px-3 py-3 lg:min-h-36 ${current ? 'bg-accent-soft' : 'bg-surface'}`}>
            <p className="flex items-center justify-between gap-1 text-sm font-semibold">
              <time dateTime={date} className="inline-flex items-center gap-2"><span className="text-muted">{weekday[i]}</span><span className="tabular-nums">{format(day,'d')}</span></time>
              {current && <span className="text-xs text-accent">오늘</span>}
            </p>
            {events.length ? <ul className="m-0 list-none space-y-1.5 p-0">{events.map((x,j) =>
              <li key={`${x.application_id}-${j}`}>
                <Link to={`/applications/${x.application_id}`} className="block rounded-md border border-line bg-surface px-2 py-1.5 no-underline hover:bg-soft">
                  <span className="flex items-center gap-1 text-xs text-muted">
                    <Icon icon={x.kind === 'deadline' ? Clock3 : Video} className="size-3 shrink-0" />
                    <span className="truncate">{x.kind === 'deadline' ? '공고 마감' : x.label ?? kinds[x.kind]}</span>
                    {x.starts_at && <span className="tabular-nums">{displayDate(null,x.starts_at).slice(11)}</span>}
                  </span>
                  <strong className="mt-0.5 block truncate text-sm font-medium">{x.company_name}</strong>
                </Link>
              </li>)}</ul> : <p className="text-xs text-muted">일정 없음</p>}
          </li>
        })}
      </ol>}
    </section>
    {query.data && <section className="nr-panel overflow-hidden">
      <div className="border-b border-line px-4 py-3 sm:px-5"><SectionHeading title="마감 가까운 공고" icon={Timer} /></div>
      {query.data.upcoming.length ? <ul className="m-0 list-none divide-y divide-line p-0">
        {query.data.upcoming.map((x) => <li key={x.application_id}>
          <Link to={`/applications/${x.application_id}`} className="flex items-center gap-4 px-4 py-3 no-underline hover:bg-soft sm:px-5">
            <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{x.company_name}</strong>
              {x.title && <span className="mt-0.5 block truncate text-xs text-muted">{x.title}</span>}</span>
            <time className="shrink-0 text-sm tabular-nums text-muted">{displayDate(x.deadline_on,x.deadline_at)}</time>
            <Icon icon={ArrowUpRight} className="hidden size-4 text-muted sm:block" />
          </Link>
        </li>)}
      </ul> : <p className="px-4 py-5 text-sm text-muted sm:px-5">마감이 정해진 지원 예정 공고가 없어요.</p>}
    </section>}
  </section>
}

const OutcomeLegend = ({ counts,whole = false }: { counts: Counts; whole?: boolean }) => {
  const { total } = decidedOutcome(counts)
  return <div className="min-w-0 space-y-2 text-sm">
    <p className="font-medium">{total > 0 ? `확정 ${total}건` : '집계할 결과 없음'}</p>
    <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1.5 text-muted">
      <div className="flex items-center gap-1.5"><span aria-hidden="true" className="nr-dot-pass size-2 rounded-full" /><dt>{whole ? '합격' : '통과'}</dt><dd className="m-0 font-medium tabular-nums text-ink">{counts.passed}</dd></div>
      <div className="flex items-center gap-1.5"><span aria-hidden="true" className="nr-dot-rejected size-2 rounded-full" /><dt>{whole ? '불합격' : '탈락'}</dt><dd className="m-0 font-medium tabular-nums text-ink">{counts.failed}</dd></div>
    </dl>
    {(counts.pending > 0 || counts.excluded > 0) && <p className="text-xs text-muted">미결정 {counts.pending} · 제외 {counts.excluded}</p>}
  </div>
}

export const InsightsPage = ({ client }: { client: SupabaseClient }) => {
  const [from,setFrom] = useState('')
  const [to,setTo] = useState('')
  const query = useWorkspaceQuery(client,'workspace_insights',insights,{from_date:from || null,to_date:to || null})
  const required = ['document','coding_test','assignment','interview_1','interview_2','interview_3_plus','final_interview']
  return <section className="space-y-6">
    <PageHeading title="통계" description="최종 합격률과 전형별 통과율을 한눈에 보세요." />
    <section className="nr-panel flex flex-wrap items-end justify-between gap-3 p-4 sm:px-5">
      <SectionHeading title="지원일로 필터" icon={ListFilter} />
      <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:w-auto">
        <Field label="지원 시작일" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        <Field label="지원 종료일" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
      </div>
    </section>
    {from && to && from > to ? <p role="alert">지원 시작일이 종료일보다 늦어요.</p> : <>
      <QueryMessage pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && <>
        <section className="nr-panel space-y-4 px-5 py-4 sm:px-7 sm:py-5">
          <SectionHeading title="전체 합격률" icon={ChartPie} />
          <div className="flex flex-wrap items-center gap-5 sm:gap-9">
            <OutcomeRing title="전체 합격률" counts={query.data.overall} large />
            <div className="space-y-2">
              <OutcomeLegend counts={query.data.overall} whole />
              <p className="text-xs leading-relaxed text-muted">비율에는 확정된 결과만 포함해요.{query.data.missing_dates > 0 && ` 지원일 미상 ${query.data.missing_dates}건 제외.`}</p>
            </div>
          </div>
        </section>
        <section className="nr-panel overflow-hidden">
          <div className="border-b border-line px-4 py-3 sm:px-5"><SectionHeading title="전형별 통과율" icon={ChartPie} /></div>
          <ul className="m-0 grid list-none gap-px bg-line p-0 sm:grid-cols-2 lg:grid-cols-3">
            {query.data.stages.filter((r) => required.includes(r.kind) || r.passed+r.failed+r.pending+r.excluded>0)
              .map((r) => <li key={r.kind} className="flex min-w-0 items-center gap-3 bg-surface px-4 py-4 sm:px-5">
                <OutcomeRing title={kinds[r.kind]} counts={r} />
                <div className="min-w-0 space-y-1"><h3 className="text-sm font-semibold">{kinds[r.kind]}</h3><OutcomeLegend counts={r} /></div>
              </li>)}
          </ul>
        </section>
      </>}
    </>}
  </section>
}
