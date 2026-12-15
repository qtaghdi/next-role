import type { Counts } from './data'

export const decidedOutcome = ({ passed,failed }: Pick<Counts,'passed'|'failed'>) => {
  const total = passed + failed
  return { total, rate: total ? 100 * passed / total : null }
}
