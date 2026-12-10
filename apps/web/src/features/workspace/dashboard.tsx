import { Button } from '@oddmash/ui/button'
import { DateSelect } from '@oddmash/ui/date-select'
import { getScheduleRange, ScheduleCalendar } from '@oddmash/ui/schedule-calendar'
import type { ScheduleCalendarLabels } from '@oddmash/ui/schedule-calendar'
import { ArrowUpRight, ChartPie, Clock3, FileText, ListFilter, Phone, Terminal, Timer, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agenda, displayDate, insights, kinds,today,useWorkspaceQuery } from './data'
import type { Counts, ScheduleEvent } from './data'
import { QueryMessage,StableButtonLabel } from './controls'
import { AddApplicationLink,Icon,PageHeading,SectionHeading } from './presentation'
import { OutcomeRing, decidedOutcome } from './outcome-ring'

const scheduleLabels: ScheduleCalendarLabels = {
  day: '일', week: '주', month: '월', agenda: '목록', previous: '이전 달', next: '다음 달',
  today: '오늘로', view: '캘린더 보기', empty: '일정 없음', openDay: '일간 보기', nextEvent: '다음 일정',
  eventCount: (count) => `일정 ${count}건`,
}

const eventIcon = (kind: ScheduleEvent['kind']) => {
  switch (kind) {
    case 'deadline': return Clock3
    case 'coding_test': return Terminal
    case 'assignment':
    case 'document': return FileText
    case 'screening_call': return Phone
    default: return Users
  }
}

const eventTime = (event: ScheduleEvent) => {
  if (!event.starts_at) return ''
  const start = displayDate(null,event.starts_at)
  if (!event.ends_at) return start.slice(11)
  const end = displayDate(null,event.ends_at)
  return `${start.slice(11)}–${start.slice(0,11) === end.slice(0,11) ? end.slice(11) : end}`
}

export const Dashboard = ({ client }: { client: SupabaseClient }) => {
  const [date,setDate] = useState(today)
  const range = getScheduleRange('month',date)
  const query = useWorkspaceQuery(client,'workspace_schedule',agenda,{range_start:range.start,range_end:range.end},{placeholderData:keepPreviousData})
  const events = query.isPlaceholderData ? [] : query.data?.events ?? []
  const rows = new Map(events.map((row) => [row.event_id,row]))
  return <section className="nr-workspace">
    <PageHeading title="일정" action={<AddApplicationLink />} />
    <div className="nr-calendar">
      <ScheduleCalendar
        date={date} today={today()} view="month" onDateChange={setDate}
        locale="ko-KR" labels={scheduleLabels}
        events={events.map((row) => ({ id:row.event_id, date:row.event_on, title:row.company_name }))}
        status={query.data && !query.isPlaceholderData ? undefined : <QueryMessage pending={query.isPending || query.isPlaceholderData} error={query.error} retry={() => void query.refetch()} />}
        renderEvent={(event) => {
          const row = rows.get(event.id)
          if (!row) return null
          return <Link to={`/applications/${row.application_id}`} className="nr-event">
            <Icon icon={eventIcon(row.kind)} className="nr-event-icon" />
            <span className="min-w-0">
              <strong className="nr-event-name" title={row.company_name}>{event.title}</strong>
              <span className="nr-event-meta">{row.kind === 'deadline' ? '공고 마감' : row.label ?? kinds[row.kind]}
                {row.starts_at && <> · <span className="tabular-nums">{eventTime(row)}</span></>}
              </span>
            </span>
          </Link>
        }}
      />
    </div>
    {query.data && <section className="nr-deadlines">
      <SectionHeading title="마감 가까운 공고" icon={Timer} />
      {query.data.upcoming.length ? <ul className="m-0 list-none divide-y divide-line p-0">
        {query.data.upcoming.map((x) => <li key={x.application_id}>
          <Link to={`/applications/${x.application_id}`} className="nr-list-row">
            <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{x.company_name}</strong>
              {x.title && <span className="mt-0.5 block truncate text-xs text-muted">{x.title}</span>}</span>
            <time className="shrink-0 text-sm tabular-nums text-muted">{displayDate(x.deadline_on,x.deadline_at)}</time>
            <Icon icon={ArrowUpRight} className="hidden size-4 text-muted sm:block" />
          </Link>
        </li>)}
      </ul> : <p className="py-3 text-sm text-muted">마감이 정해진 지원 예정 공고가 없어요.</p>}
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

const emptyPeriod = { from:'',to:'' }
const dateLabels = { year:'년',month:'월',day:'일' }

export const InsightsPage = ({ client }: { client: SupabaseClient }) => {
  const [draft,setDraft] = useState(emptyPeriod)
  const [period,setPeriod] = useState(emptyPeriod)
  const invalid = Boolean(draft.from && draft.to && draft.from > draft.to)
  const dirty = draft.from !== period.from || draft.to !== period.to
  const query = useWorkspaceQuery(client,'workspace_insights',insights,
    {from_date:period.from || null,to_date:period.to || null},{placeholderData:keepPreviousData})
  const pending = query.isPending || query.isPlaceholderData
  const required = ['document','coding_test','assignment','interview_1','interview_2','interview_3_plus','final_interview']
  return <section className="space-y-6">
    <PageHeading title="통계" />
    <section className="nr-insights-filter">
      <SectionHeading title="지원일로 필터" icon={ListFilter} />
      <form className="nr-period-form" onSubmit={(event) => {
        event.preventDefault()
        if (dirty && !invalid) setPeriod(draft)
      }}>
        <div className="nr-period-dates">
          <DateSelect mode="date" showClear={false} label="지원 시작일" labels={dateLabels} value={draft.from}
            aria-invalid={invalid || undefined} aria-describedby={invalid ? 'nr-period-error' : undefined}
            onValueChange={(from) => setDraft(current => ({...current,from}))} />
          <DateSelect mode="date" showClear={false} label="지원 종료일" labels={dateLabels} value={draft.to}
            aria-invalid={invalid || undefined} aria-describedby={invalid ? 'nr-period-error' : undefined}
            onValueChange={(to) => setDraft(current => ({...current,to}))} />
        </div>
        <div className="nr-period-actions">
          <Button size="sm" type="submit" disabled={!dirty || invalid}>
            <StableButtonLabel pending={query.isPlaceholderData} text="적용" pendingText="적용 중…" />
          </Button>
          <Button size="sm" variant="ghost" disabled={!draft.from && !draft.to && !period.from && !period.to} onClick={() => {
            setDraft(emptyPeriod)
            setPeriod(emptyPeriod)
          }}>초기화</Button>
          <p id="nr-period-error" role={invalid ? 'alert' : undefined} className="nr-period-warning" data-visible={invalid || undefined}>지원 시작일이 종료일보다 늦어요.</p>
        </div>
      </form>
    </section>
    <div className="nr-insights-readout">
    <div className="nr-insights-query-state">
      {query.isPlaceholderData ? <p className="text-xs text-muted" role="status">기간 적용 중 · 이전 결과를 표시하고 있어요.</p>
        : <QueryMessage pending={pending} error={query.error} retry={() => void query.refetch()} />}
    </div>
    <div className="nr-insights-results" aria-busy={pending}>
      {query.data && <>
        <section className="nr-reading-section">
          <SectionHeading title="전체 합격률" icon={ChartPie} />
          <div className="nr-insights-overview">
            <OutcomeRing title="전체 합격률" counts={query.data.overall} large />
            <OutcomeLegend counts={query.data.overall} whole />
            <p className="nr-insights-overview-note text-xs leading-relaxed text-muted">비율에는 확정된 결과만 포함해요.{query.data.missing_dates > 0 && ` 지원일 미상 ${query.data.missing_dates}건 제외.`}</p>
          </div>
        </section>
        <section className="nr-reading-section">
          <SectionHeading title="전형별 통과율" icon={ChartPie} />
          <ul className="nr-insights-stages">
            {query.data.stages.filter((r) => required.includes(r.kind) || r.passed+r.failed+r.pending+r.excluded>0)
              .map((r) => <li key={r.kind} className="nr-insights-stage">
                <OutcomeRing title={kinds[r.kind]} counts={r} />
                <div className="min-w-0 space-y-1"><h3 className="text-sm font-semibold">{kinds[r.kind]}</h3><OutcomeLegend counts={r} /></div>
              </li>)}
          </ul>
        </section>
      </>}
    </div>
    </div>
  </section>
}
