import { TZDate } from '@date-fns/tz'
import { Button } from '@oddmash/ui/button'
import { DateSelect } from '@oddmash/ui/date-select'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@oddmash/ui/dialog'
import { Select } from '@oddmash/ui/select'
import type { SupabaseClient } from '@supabase/supabase-js'
import { keepPreviousData } from '@tanstack/react-query'
import { format, subDays } from 'date-fns'
import { ChartPie } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { QueryError } from './controls'
import { insights, kinds, seoul, useWorkspaceQuery } from './data'
import type { Counts } from './data'
import { LoadingRegion, Placeholder } from './loading'
import { OutcomeRing, decidedOutcome } from './outcome-ring'
import { PageHeading, SectionHeading } from './presentation'
import { useSeoulDate } from './seoul-date'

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
          <DialogClose asChild><Button size="sm" variant="danger">취소</Button></DialogClose>
          <Button size="sm" type="submit" disabled={invalid || (!draft.from && !draft.to)}>적용</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}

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
  const stages = (query.data?.stages ?? []).filter(row => row.passed+row.failed+row.pending+row.excluded > 0)
    .sort((a,b) => Number(decidedOutcome(b).total > 0) - Number(decidedOutcome(a).total > 0))
  const choosePeriod = (value: string) => {
    if (value === 'custom') {
      setEditor(current => ({open:true,instance:current.instance+1}))
    } else if (value === 'all' || value === '30' || value === '90') {
      setFilter({preset:value,period:emptyPeriod})
    }
  }
  return <section className="nr-workspace-page">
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
          {decidedOutcome(query.data.overall).total > 0 && <OutcomeRing title="전체 합격률" counts={query.data.overall} large />}
          <OutcomeLegend counts={query.data.overall} whole />
        </div>
        <p className="nr-insights-note">비율은 합격·불합격이 확정된 지원만 집계해요.{query.data.missing_dates > 0 && ` 지원일 미상 ${query.data.missing_dates}건 제외.`}</p>
      </section>
      <section className="nr-insights-stages">
        <SectionHeading title="전형별 통과율" icon={ChartPie} />
        {stages.length ? <ul>
          {stages.map((r) => <li key={r.kind}>
              <OutcomeRing title={kinds[r.kind]} counts={r} />
              <div className="nr-insights-stage-info"><h3>{kinds[r.kind]}</h3><OutcomeLegend counts={r} /></div>
            </li>)}
        </ul> : <p className="text-sm text-muted">이 기간에 기록된 전형이 없어요.</p>}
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
