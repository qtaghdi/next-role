import { getScheduleRange, ScheduleCalendar } from '@oddmash/ui/schedule-calendar'
import type { ScheduleCalendarLabels } from '@oddmash/ui/schedule-calendar'
import { ArrowUpRight, Clock3, FileText, Phone, Terminal, Timer, Users } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agenda, displayDate, kinds, readCalendarSnapshot, saveCalendarSnapshot, useWorkspaceQuery } from './data'
import type { ScheduleEvent } from './data'
import { QueryError } from './controls'
import { LoadingRows } from './loading'
import { AddApplicationLink,Icon,PageHeading,SectionHeading } from './presentation'
import { useSeoulDate } from './seoul-date'
import { CalendarMonthToolbar } from './calendar-month-toolbar'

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

export const Dashboard = ({ client, ownerId }: { client: SupabaseClient; ownerId: string }) => {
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
  const cache = useQueryClient()
  const rangeKey = `${range.start}/${range.end}`
  const query = useWorkspaceQuery(client,'workspace_schedule',agenda,{range_start:range.start,range_end:range.end},{
    placeholderData:keepPreviousData,
    initialData:() => readCalendarSnapshot(ownerId,rangeKey),
    initialDataUpdatedAt:0,
  })
  const { data, dataUpdatedAt, isPlaceholderData } = query
  const isCurrentMonth = date.slice(0,7) === currentDate.slice(0,7)
  useEffect(() => {
    if (isCurrentMonth && data && dataUpdatedAt && !isPlaceholderData) saveCalendarSnapshot(ownerId,rangeKey,dataUpdatedAt,data)
  },[ownerId,rangeKey,data,dataUpdatedAt,isPlaceholderData,isCurrentMonth])
  useEffect(() => {
    const midnight = Date.parse(currentDate + 'T00:00:00+09:00')
    void cache.invalidateQueries({queryKey:['workspace','workspace_schedule'],
      predicate:({state}) => state.dataUpdatedAt > 0 && state.dataUpdatedAt < midnight})
  },[cache,currentDate])
  const events = query.data?.events ?? []
  const loadingEvents = query.isPending || query.isPlaceholderData
  const rows = new Map(events.map((row) => [row.event_id,row]))
  return <section className="nr-workspace-page">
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
          : undefined}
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
    <QueryError error={query.error} retry={() => void query.refetch()} />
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
      </ul> : query.data && <p className="py-3 text-sm text-muted">예정된 마감 없음</p>}
    </section>
  </section>
}
