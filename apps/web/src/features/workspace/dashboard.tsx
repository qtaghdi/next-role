import { TZDate } from '@date-fns/tz'
import { Button, IconButton } from '@oddmash/ui/button'
import { DateSelect } from '@oddmash/ui/date-select'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { Select } from '@oddmash/ui/select'
import { getScheduleRange, ScheduleCalendar } from '@oddmash/ui/schedule-calendar'
import type { ScheduleCalendarLabels } from '@oddmash/ui/schedule-calendar'
import { ArrowUpRight, ChartPie, ChevronDown, ChevronLeft, ChevronRight, Clock3, FileText, Phone, Terminal, Timer, Users } from 'lucide-react'
import { addMonths, format, subDays } from 'date-fns'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agenda, displayDate, insights, kinds, seoul, useWorkspaceQuery } from './data'
import type { Counts, ScheduleEvent } from './data'
import { QueryError } from './controls'
import { LoadingRegion, LoadingRows, Placeholder } from './loading'
import { AddApplicationLink,Icon,PageHeading,SectionHeading } from './presentation'
import { OutcomeRing, decidedOutcome } from './outcome-ring'
import { useSeoulDate } from './seoul-date'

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

const monthLabel = new Intl.DateTimeFormat('ko-KR', { year:'numeric', month:'long', timeZone:'UTC' })
const yearsPerPage = 12
const firstYearOnPage = (year: number) => Math.floor(year / yearsPerPage) * yearsPerPage

const CalendarMonthToolbar = ({ date, today, titleId, onDateChange, onToday }: {
  date: string
  today: string
  titleId: string
  onDateChange: (next: string) => void
  onToday: () => void
}) => {
  const [open,setOpen] = useState(false)
  const [step,setStep] = useState<'year' | 'month'>('year')
  const [chosenYear,setChosenYear] = useState(Number(date.slice(0,4)))
  const [firstYear,setFirstYear] = useState(() => firstYearOnPage(chosenYear))
  const selectedChoice = useRef<HTMLButtonElement>(null)
  const currentYear = Number(date.slice(0,4))
  const currentMonth = Number(date.slice(5,7))

  useLayoutEffect(() => {
    if (open) selectedChoice.current?.focus()
  },[open,step])

  const chooseMonth = (month: number) => {
    const target = String(chosenYear).padStart(4,'0') + '-' + String(month).padStart(2,'0')
    if (target !== date.slice(0,7)) onDateChange(today.startsWith(target + '-') ? today : target + '-01')
    setOpen(false)
  }
  const shiftMonth = (offset: number) => {
    const day = new TZDate(date + 'T00:00:00Z','UTC')
    onDateChange(format(addMonths(day,offset),'yyyy-MM-dd'))
  }

  return <header className="om-schedule-toolbar om-schedule-month-toolbar nr-calendar-toolbar" data-om-fixed-view>
    <div className="om-schedule-period">
      <IconButton size="sm" variant="ghost" aria-label="이전 달" onClick={() => shiftMonth(-1)}><Icon icon={ChevronLeft} /></IconButton>
      <Dialog open={open} onOpenChange={next => {
        if (next) {
          setStep('year')
          setChosenYear(currentYear)
          setFirstYear(firstYearOnPage(currentYear))
        }
        setOpen(next)
      }}>
        <DialogTrigger asChild>
          <Button id={titleId} className="nr-calendar-month-button" size="sm" variant="ghost">
            {monthLabel.format(new Date(date + 'T00:00:00Z'))}<Icon icon={ChevronDown} />
          </Button>
        </DialogTrigger>
        <DialogContent onOpenAutoFocus={event => {
          if (!selectedChoice.current) return
          event.preventDefault()
          selectedChoice.current.focus()
        }}>
          <div className="nr-calendar-picker-heading">
            {step === 'month' && <IconButton size="sm" variant="ghost" aria-label="연도 다시 선택"
              title="연도 다시 선택" onClick={() => setStep('year')}><Icon icon={ChevronLeft} /></IconButton>}
            <DialogTitle>{step === 'year' ? '연도 선택' : chosenYear + '년 월 선택'}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">
            {step === 'year' ? '연도를 고르면 월을 선택할 수 있어요.' : '월을 선택하면 해당 달로 이동해요.'}
          </DialogDescription>
          {step === 'year' ? <>
            <div className="nr-calendar-picker-years">
              <IconButton size="sm" variant="ghost" aria-label="이전 연도 범위" disabled={firstYear < yearsPerPage}
                onClick={() => setFirstYear(value => value - yearsPerPage)}><Icon icon={ChevronLeft} /></IconButton>
              <p aria-live="polite">{firstYear}년–{firstYear + yearsPerPage - 1}년</p>
              <IconButton size="sm" variant="ghost" aria-label="다음 연도 범위" disabled={firstYear + yearsPerPage > 9999}
                onClick={() => setFirstYear(value => value + yearsPerPage)}><Icon icon={ChevronRight} /></IconButton>
            </div>
            <div className="nr-calendar-picker-grid" role="group" aria-label="연도">
              {Array.from({length:yearsPerPage},(_,index) => firstYear + index).map(year =>
                <Button key={year} size="sm" variant={year === chosenYear ? 'primary' : 'ghost'}
                  ref={year === chosenYear ? selectedChoice : undefined} disabled={year < 1 || year > 9999}
                  onClick={() => { setChosenYear(year); setStep('month') }}>{year}년</Button>)}
            </div>
          </> :
            <div className="nr-calendar-picker-grid mt-3" role="group" aria-label="월">
              {Array.from({length:12},(_,index) => index + 1).map(month =>
                <Button key={month} size="sm" variant={chosenYear === currentYear && month === currentMonth ? 'primary' : 'ghost'}
                  ref={month === currentMonth ? selectedChoice : undefined} onClick={() => chooseMonth(month)}>{month}월</Button>)}
            </div>
          }
        </DialogContent>
      </Dialog>
      <IconButton size="sm" variant="ghost" aria-label="다음 달" onClick={() => shiftMonth(1)}><Icon icon={ChevronRight} /></IconButton>
    </div>
    <Button size="sm" variant="ghost" className="om-schedule-return" disabled={date === today}
      data-reserved={date === today || undefined} aria-hidden={date === today || undefined} onClick={onToday}>오늘로</Button>
  </header>
}

export const Dashboard = ({ client }: { client: SupabaseClient }) => {
  const currentDate = useSeoulDate()
  const [selectedDate,setSelectedDate] = useState<string | null>(null)
  const date = selectedDate ?? currentDate
  const calendar = useRef<HTMLDivElement>(null)
  const focusToday = useRef(false)
  const monthTitleId = useId()
  useLayoutEffect(() => {
    if (!focusToday.current) return
    focusToday.current = false
    calendar.current?.querySelector<HTMLButtonElement>('button[aria-current="date"]')?.focus()
  },[date])
  const changeDate = (next: string) => setSelectedDate(next === currentDate ? null : next)
  const range = getScheduleRange('month',date)
  const query = useWorkspaceQuery(client,'workspace_schedule',agenda,{range_start:range.start,range_end:range.end},{placeholderData:keepPreviousData,cacheDate:currentDate})
  const events = query.data?.events ?? []
  const loadingEvents = query.isPending || query.isPlaceholderData
  const rows = new Map(events.map((row) => [row.event_id,row]))
  return <section className="nr-workspace">
    <PageHeading title="일정" action={<AddApplicationLink />} />
    <div className="nr-calendar nr-calendar-with-month-picker" ref={calendar}>
      <CalendarMonthToolbar date={date} today={currentDate} titleId={monthTitleId} onDateChange={changeDate}
        onToday={() => { focusToday.current = true; changeDate(currentDate) }} />
      <ScheduleCalendar
        date={date} today={currentDate} view="month" aria-labelledby={monthTitleId}
        onDateChange={changeDate}
        locale="ko-KR" labels={scheduleLabels}
        events={events.map((row) => ({ id:row.event_id, date:row.event_on, title:row.company_name }))}
        status={loadingEvents ? <LoadingRows label="선택한 날짜의 일정을 불러오는 중이에요." />
          : !query.data ? <QueryError error={query.error} retry={() => void query.refetch()} /> : undefined}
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
    <section className="nr-deadlines">
      <SectionHeading title="마감 가까운 공고" icon={Timer} />
      {query.isPending ? <LoadingRows label="마감 일정을 불러오는 중이에요." /> : query.data?.upcoming.length ? <ul className="m-0 list-none divide-y divide-line p-0">
        {query.data.upcoming.map((x) => <li key={x.application_id}>
          <Link to={`/applications/${x.application_id}`} className="nr-list-row">
            <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{x.company_name}</strong>
              {x.title && <span className="mt-0.5 block truncate text-xs text-muted">{x.title}</span>}</span>
            <time className="shrink-0 text-sm tabular-nums text-muted">{displayDate(x.deadline_on,x.deadline_at)}</time>
            <Icon icon={ArrowUpRight} className="hidden size-4 text-muted sm:block" />
          </Link>
        </li>)}
      </ul> : query.data && <p className="py-3 text-sm text-muted">마감이 정해진 지원 예정 공고가 없어요.</p>}
    </section>
  </section>
}

const OutcomeLegend = ({ counts, whole = false }: { counts: Counts; whole?: boolean }) => {
  const { total } = decidedOutcome(counts)
  return <div className={whole ? 'nr-insights-legend nr-insights-legend--overall' : 'nr-insights-legend'}>
    <p className="nr-insights-decided">{total > 0 ? `결과 확정 ${total}건` : '집계할 결과 없음'}</p>
    <dl>
      <div><span aria-hidden="true" className="nr-dot-pass" /><dt>{whole ? '합격' : '통과'}</dt><dd>{counts.passed}</dd></div>
      <div><span aria-hidden="true" className="nr-dot-rejected" /><dt>{whole ? '불합격' : '탈락'}</dt><dd>{counts.failed}</dd></div>
    </dl>
    {(counts.pending > 0 || counts.excluded > 0) &&
      <p className="nr-insights-outstanding">{[counts.pending > 0 && `미결정 ${counts.pending}`, counts.excluded > 0 && `제외 ${counts.excluded}`].filter(Boolean).join(' · ')}</p>}
  </div>
}

type Period = { from: string; to: string }
type Preset = 'all' | '30' | '90'
type Filter = { preset: Preset | 'custom'; period: Period }

const emptyPeriod: Period = { from:'',to:'' }
const dateLabels = { year:'년',month:'월',day:'일',clear:'날짜 지우기' }
const periodOptions = [
  { value:'all',label:'전체 기간' },
  { value:'30',label:'최근 30일' },
  { value:'90',label:'최근 90일' },
  { value:'custom',label:'직접 설정' },
]

const presetPeriod = (currentDate: string, days: number): Period => {
  const end = new TZDate(currentDate + 'T00:00:00+09:00',seoul)
  return { from:format(subDays(end,days-1),'yyyy-MM-dd'), to:currentDate }
}

const periodSummary = ({ from, to }: Period) => {
  if (from && to) return `${from} ~ ${to}`
  return from ? `${from} 이후` : `${to} 이전`
}

const CustomPeriodDialog = ({ open, onOpenChange, initial, onApply, restoreFocus }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: Period
  onApply: (period: Period) => void
  restoreFocus: () => void
}) => {
  const [draft,setDraft] = useState(initial)
  const errorId = useId()
  const invalid = Boolean(draft.from && draft.to && draft.from > draft.to)
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="nr-insights-period-dialog" onCloseAutoFocus={(event) => {
      event.preventDefault()
      restoreFocus()
    }}>
      <DialogTitle className="text-lg font-semibold tracking-tight">지원 기간 설정</DialogTitle>
      <DialogDescription className="mt-1 text-sm text-muted">시작일, 종료일 중 하나만 지정해도 돼요.</DialogDescription>
      <form className="nr-insights-period-form" onSubmit={(event) => {
        event.preventDefault()
        if (!invalid && (draft.from || draft.to)) onApply(draft)
      }}>
        <div className="nr-insights-period-dates">
          <DateSelect mode="date" label="지원 시작일" labels={dateLabels} value={draft.from}
            aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
            onValueChange={(from) => setDraft(current => ({...current,from}))} />
          <DateSelect mode="date" label="지원 종료일" labels={dateLabels} value={draft.to}
            aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
            onValueChange={(to) => setDraft(current => ({...current,to}))} />
        </div>
        <p id={errorId} aria-live="polite" className="nr-insights-period-error">{invalid && '지원 시작일이 종료일보다 늦어요.'}</p>
        <div className="nr-insights-period-actions">
          <DialogClose asChild><Button size="sm" variant="ghost">취소</Button></DialogClose>
          <Button size="sm" type="submit" disabled={invalid || (!draft.from && !draft.to)}>적용</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}

const primaryStages = ['document','coding_test','assignment','interview_1','interview_2','interview_3_plus','final_interview']

export const InsightsPage = ({ client }: { client: SupabaseClient }) => {
  const [{preset,period:customPeriod},setFilter] = useState<Filter>({preset:'all',period:emptyPeriod})
  const currentDate = useSeoulDate()
  const period = preset === '30' || preset === '90' ? presetPeriod(currentDate,Number(preset)) : customPeriod
  const [editor,setEditor] = useState({open:false,instance:0})
  const trigger = useRef<HTMLButtonElement>(null)
  const scopeId = useId()
  const query = useWorkspaceQuery(client,'workspace_insights',insights,
    {from_date:period.from || null,to_date:period.to || null},{placeholderData:keepPreviousData})
  const pending = query.isPending || query.isPlaceholderData
  const choosePeriod = (value: string) => {
    if (value === 'custom') {
      setEditor(current => ({open:true,instance:current.instance+1}))
    } else if (value === 'all' || value === '30' || value === '90') {
      setFilter({preset:value,period:emptyPeriod})
    }
  }
  return <section className="nr-insights">
    <PageHeading title="통계" action={
      <Select ref={trigger} className="nr-insights-period-trigger" aria-label="지원 기간"
        aria-describedby={preset !== 'all' ? scopeId : undefined}
        options={periodOptions} value={preset === 'custom' ? '' : preset} placeholder="지정한 기간" onValueChange={choosePeriod} />
    } />
    <CustomPeriodDialog key={editor.instance} open={editor.open} initial={period}
      onOpenChange={(open) => setEditor(current => ({...current,open}))}
      onApply={(period) => {
        setFilter({preset:'custom',period})
        setEditor(current => ({...current,open:false}))
      }}
      restoreFocus={() => trigger.current?.focus()} />
    <span className="sr-only" id={scopeId}>{preset !== 'all' && periodSummary(period)}</span>
    <div className="sr-only" role="status">{query.isPlaceholderData ? '기간 적용 중 · 이전 집계 표시' : ''}</div>
    {query.data ? <div className="nr-insights-results" aria-busy={pending}>
      <section className="nr-insights-overview">
        <div className="nr-insights-section-heading">
          <SectionHeading title="전체 합격률" icon={ChartPie} />
          <span className="nr-insights-scope" aria-hidden="true">{query.isPlaceholderData
            ? '기간 적용 중 · 이전 집계 표시'
            : preset !== 'all' && periodSummary(period)}</span>
        </div>
        <div className="nr-insights-overview-body">
          <OutcomeRing title="전체 합격률" counts={query.data.overall} large />
          <OutcomeLegend counts={query.data.overall} whole />
        </div>
        <p className="nr-insights-note">비율은 합격·불합격이 확정된 지원만 집계해요.{query.data.missing_dates > 0 && ` 지원일 미상 ${query.data.missing_dates}건 제외.`}</p>
      </section>
      <section className="nr-insights-stages">
        <SectionHeading title="전형별 통과율" icon={ChartPie} />
        <ul>
          {query.data.stages.filter((r) => primaryStages.includes(r.kind) || r.passed+r.failed+r.pending+r.excluded>0)
            .map((r) => <li key={r.kind}>
              <OutcomeRing title={kinds[r.kind]} counts={r} />
              <div className="nr-insights-stage-info"><h3>{kinds[r.kind]}</h3><OutcomeLegend counts={r} /></div>
            </li>)}
        </ul>
      </section>
    </div> : pending ? <LoadingRegion label="통계를 불러오는 중이에요.">
      <div className="nr-insights-results">
        <section className="nr-insights-overview">
          <Placeholder className="h-5 w-28" />
          <div className="nr-insights-overview-body">
            <Placeholder className="size-28 shrink-0 rounded-full" />
            <div className="min-w-0 space-y-3">
              <Placeholder className="h-4 w-24 max-w-full" />
              <Placeholder className="h-3 w-40 max-w-full" />
            </div>
          </div>
          <Placeholder className="h-3 w-56 max-w-full" />
        </section>
        <section className="nr-insights-stages">
          <Placeholder className="h-5 w-32" />
          <ul>{['first','second','third','fourth'].map((key) => <li key={key}>
            <Placeholder className="size-16 shrink-0 rounded-full" />
            <div className="min-w-0 space-y-2"><Placeholder className="h-4 w-24" /><Placeholder className="h-3 w-20" /></div>
          </li>)}</ul>
        </section>
      </div>
    </LoadingRegion> : <QueryError error={query.error} retry={() => void query.refetch()} />}
  </section>
}
