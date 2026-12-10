import { Button } from '@oddmash/ui/button'
import { addDays, startOfWeek,format } from 'date-fns'
import { TZDate } from '@date-fns/tz'
import { useState } from 'react'
import { Link } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { agenda, displayDate, insights, kinds,seoul,today,useWorkspaceQuery } from './data'
import type { Counts } from './data'
import { Field,QueryMessage } from './controls'

const getMonday = () => startOfWeek(TZDate.tz(seoul),{weekStartsOn:1})
const iso = (day: Date) => format(day,'yyyy-MM-dd')
export const Dashboard = ({ client }: { client: SupabaseClient }) => {
  const [monday,setMonday] = useState<Date>(getMonday)
  const query = useWorkspaceQuery(client,'workspace_agenda',agenda,{monday:iso(monday)})
  const days = Array.from({length:7},(_,i) => addDays(monday,i))
  return <section className="space-y-7">
    <header className="flex items-center justify-between gap-4"><h1 className="text-3xl font-semibold">홈</h1><Link className="underline" to="/applications/new">공고 추가</Link></header>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-semibold">주간 일정</h2>
      <div className="flex gap-2">
        <Button onClick={() => setMonday(addDays(monday,-7))}>이전 주</Button>
        <Button onClick={() => setMonday(getMonday())}>이번 주</Button>
        <Button onClick={() => setMonday(addDays(monday,7))}>다음 주</Button>
      </div>
    </div>
    <QueryMessage pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
    {query.data && <><ol className="grid list-none gap-2 p-0 lg:grid-cols-7">
      {days.map((day,i) => {
        const date = iso(day); const events = query.data.events.filter((x) => x.event_on===date)
        return <li key={date} className="space-y-2 border-t border-neutral-500/30 py-2">
          <p className="font-medium"><time dateTime={date}>{date.slice(5)} {['월','화','수','목','금','토','일'][i]}</time>{date===today() && ' · 오늘'}</p>
          {events.length ? <ul className="list-none space-y-2 p-0">{events.map((x,j) => <li key={`${x.application_id}-${j}`} className="text-sm">
            <span className="block">{x.kind === 'deadline' ? '공고 마감' : x.label ?? kinds[x.kind]}{x.starts_at && ` · ${displayDate(null,x.starts_at).slice(11)}`}</span>
            <Link className="underline" to={`/applications/${x.application_id}`}>{x.company_name}</Link>
          </li>)}</ul> : <p className="text-sm opacity-70">일정 없음</p>}
        </li>
      })}
    </ol>
    <section className="space-y-4"><h2 className="text-xl font-semibold">마감 가까운 공고</h2>
      {query.data.upcoming.length ? <ul className="list-none divide-y divide-neutral-500/25 p-0">
        {query.data.upcoming.map((x) => <li key={x.application_id} className="flex flex-wrap justify-between gap-2 py-3">
          <Link className="underline" to={`/applications/${x.application_id}`}>{x.company_name}{x.title && ` · ${x.title}`}</Link>
          <span>{displayDate(x.deadline_on,x.deadline_at)}</span>
        </li>)}
      </ul> : <p>마감이 정해진 지원 예정 공고가 없어요.</p>}
    </section></>}
  </section>
}

const Rate = ({ title,counts }: { title: string; counts: Counts }) => {
  const denominator = counts.passed+counts.failed
  const percentage = denominator ? (100*counts.passed/denominator).toFixed(1) : null
  return <li className="space-y-2 border-t border-neutral-500/25 py-3">
    <p className="flex flex-wrap justify-between gap-2"><strong>{title}</strong>{percentage ? `${percentage}% (${counts.passed}/${denominator})` : '집계할 결과 없음'}</p>
    {denominator > 0 && <progress className="w-full" aria-label={`${title} 합격 또는 통과 비율`} max={denominator} value={counts.passed} />}
    <p className="text-sm opacity-80">합격·통과 {counts.passed} · 불합격·탈락 {counts.failed} · 미결정 {counts.pending} · 제외 {counts.excluded}</p>
  </li>
}

export const InsightsPage = ({ client }: { client: SupabaseClient }) => {
  const [from,setFrom] = useState('')
  const [to,setTo] = useState('')
  const query = useWorkspaceQuery(client,'workspace_insights',insights,{from_date:from || null,to_date:to || null})
  const required = ['document','coding_test','assignment','interview_1','interview_2','interview_3_plus','final_interview']
  return <section className="space-y-6"><h1 className="text-3xl font-semibold">통계</h1>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="지원 시작일" type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
      <Field label="지원 종료일" type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
    </div>
    {from && to && from > to ? <p role="alert">지원 시작일이 종료일보다 늦어요.</p> : <>
      <QueryMessage pending={query.isPending} error={query.error} retry={() => void query.refetch()} />
      {query.data && <><p className="text-sm">확정된 결과만 비율에 포함해요.{query.data.missing_dates > 0 && ` 지원일 미상 ${query.data.missing_dates}건 제외.`}</p>
        <ul className="list-none p-0"><Rate title="지원 전체" counts={query.data.overall} />
          {query.data.stages.filter((r) => required.includes(r.kind) || r.passed+r.failed+r.pending+r.excluded>0)
            .map((r) => <Rate key={r.kind} title={kinds[r.kind]} counts={r} />)}
        </ul>
      </>}
    </>}
  </section>
}
