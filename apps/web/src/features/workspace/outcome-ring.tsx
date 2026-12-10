import type { Counts } from './data'

export const decidedOutcome = ({ passed,failed }: Pick<Counts,'passed'|'failed'>) => {
  const total = passed + failed
  return { total, rate: total ? 100 * passed / total : null }
}

export const OutcomeRing = ({ counts,title,large = false }: { counts: Counts; title: string; large?: boolean }) => {
  const { total,rate } = decidedOutcome(counts)
  const label = rate === null ? '—' : `${rate.toFixed(1)}%`
  return <div role="img" aria-label={rate === null ? `${title}: 집계할 결과 없음`
    : `${title}: ${label}, 확정 ${total}건 중 통과 ${counts.passed}건, 탈락 ${counts.failed}건`}
    className={`relative shrink-0 ${large ? 'size-36 sm:size-40' : 'size-[70px]'}`}>
    <svg aria-hidden="true" viewBox="0 0 100 100" className="size-full -rotate-90" fill="none">
      <circle cx="50" cy="50" r="43" strokeWidth="9" className={rate === null ? 'nr-ring-empty' : 'nr-ring-rejected'} />
      {rate !== null && rate > 0 && <circle cx="50" cy="50" r="43" strokeWidth="9" pathLength="100"
        strokeDasharray={rate === 100 ? undefined : `${rate} ${100-rate}`} className="nr-ring-pass" />}
    </svg>
    <span aria-hidden="true" className={`absolute inset-0 grid place-items-center font-semibold tracking-tight tabular-nums ${large ? 'text-3xl sm:text-4xl' : 'text-sm'} ${rate === null ? 'text-muted' : ''}`}>{label}</span>
  </div>
}
