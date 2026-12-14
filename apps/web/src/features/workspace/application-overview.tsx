import { ExternalLink, Star } from 'lucide-react'
import { Field, Fold } from './controls'
import { Icon, SectionHeading } from './presentation'

const reviewSites = [
  {name:'잡플래닛',field:'jobplanet_review_url',host:'www.jobplanet.co.kr',scope:'jobplanet.co.kr/companies',isReview:(path: string) => /^\/companies\/\d+\/(?:reviews|overview|interviews)(?:\/|$)/.test(path)},
  {name:'블라인드',field:'blind_review_url',host:'www.teamblind.com',scope:'teamblind.com/kr/company',isReview:(path: string) => /^\/kr\/company\/[^/]+\/reviews(?:\/|$)/.test(path)},
] as const

const importedFields = ['이관 전 상태','기업 규모','병특','이전 할 일','이관 전 예상 연봉'] as const
const visibleFacts = ['이전 할 일','기업 규모','병특'] as const
const unknown = new Set(['미기록','미확인','미정','알 수 없음','기타','-'])
type Fact = { label: string; value: string }

const reviewLink = (value: string) => {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    const site = reviewSites.find((entry) => entry.host === url.hostname && entry.isReview(url.pathname))
    return site ? {name:site.name,url:url.href} : null
  } catch {
    return null
  }
}

const reviewFromLine = (line: string) => {
  const match = /^기업 리뷰:\s*(https:\/\/\S+)\s*$/.exec(line)
  return match ? reviewLink(match[1]) : null
}

export const withoutReviewLinks = (notes: string | null) =>
  (notes ?? '').split(/\r?\n/).filter((line) => !reviewFromLine(line)).join('\n').trim()

export const saveCompanyReviewLinks = (notes: string | null, values: Pick<FormData,'get'>) => {
  const kept = withoutReviewLinks(notes)
  const lines = reviewSites.flatMap((site) => {
    const value = String(values.get(site.field) ?? '').trim()
    if (!value) return []
    const review = reviewLink(value)
    if (!review || review.name!==site.name) throw new Error(`${site.name}의 회사 리뷰 페이지 주소를 입력하세요.`)
    return [`기업 리뷰: ${review.url}`]
  })
  return [kept,...lines].filter(Boolean).join('\n') || null
}

export const CompanyReviewFields = ({links}: {links: ReadonlyMap<string,string>}) =>
  <Fold title="회사 리뷰 링크">
    <div className="grid gap-3">
      <p className="text-sm text-muted">찾아본 회사의 정확한 리뷰 주소를 연결할 수 있어요. 비워두면 회사명으로 찾아요.</p>
      {reviewSites.map((site) => <Field key={site.field} name={site.field} label={`${site.name} 리뷰 링크`}
        type="text" inputMode="url" maxLength={2048} defaultValue={links.get(site.name)} />)}
    </div>
  </Fold>

export const parseApplicationOverview = (notes: string | null, checklist: string[]) => {
  const allLines = (notes ?? '').trim().split(/\r?\n/)
  const hasImportMarker = allLines.some((line) => /^이관 전 상태: .+/.test(line))
  const labels = new Set(checklist.map((label) => label.trim()))
  const original: string[] = []
  const overview: string[] = []
  const facts: Record<string,string> = {}
  const links = new Map<string,string>()
  for (const line of allLines) {
    const link = reviewFromLine(line)
    if (link) {
      links.set(link.name,link.url)
      continue
    }
    const checkedLabel = /^- \[[ xX]\]\s+(.+)$/.exec(line)?.[1].trim()
    const field = hasImportMarker ? importedFields.find((key) => line.startsWith(`${key}: `)) : undefined
    if (field) {
      facts[field] = line.slice(field.length+2).trim()
      original.push(line)
    } else if (hasImportMarker && checkedLabel && labels.has(checkedLabel)) {
      original.push(line)
    } else {
      overview.push(line)
    }
  }
  return {
    note:overview.join('\n').trim(),
    imported:original.join('\n'),
    facts:visibleFacts.flatMap((label): Fact[] => facts[label] && !unknown.has(facts[label]) && (label === '병특' || facts[label] !== '없음') ?
      [{label:label === '이전 할 일' ? '남겨둔 할 일' : label,value:facts[label]}] : []),
    links,
  }
}

const brief = (value: string) => {
  const lines = value.split('\n')
  const characters = Array.from(lines.slice(0,3).join('\n'))
  if (lines.length<=3 && characters.length<=220) return value
  return `${characters.slice(0,220).join('').trimEnd()}…`
}
type Overview = ReturnType<typeof parseApplicationOverview>

export const ApplicationOverview = ({ overview }: { overview: Overview }) => {
  const excerpt = brief(overview.note)
  return <div className="min-w-0 space-y-2">
    {overview.note && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{excerpt}</p>}
    {overview.facts.length>0 && <dl className="grid min-w-0 gap-1.5 text-sm">
      {overview.facts.map(({label,value}) => <div className="flex flex-wrap gap-x-2" key={label}>
        <dt className="text-muted">{label}</dt><dd className="m-0 min-w-0 break-words">{value}</dd>
      </div>)}
    </dl>}
    {!overview.note && !overview.facts.length && <p className="text-sm text-muted">아직 개요 메모가 없어요. 지원 이유나 확인할 점을 남겨보세요.</p>}
    {excerpt!==overview.note && <Fold title="메모 전체 보기">
      <p className="whitespace-pre-wrap break-words text-sm">{overview.note}</p>
    </Fold>}
  </div>
}

export const CompanyReviews = ({ companyName,links }: { companyName: string; links: ReadonlyMap<string,string> }) =>
  <section className="nr-reading-section" aria-label="회사 리뷰">
    <SectionHeading title="회사 리뷰" icon={Star} />
    <p className="text-sm text-muted">리뷰와 평점은 출처에서 확인해요. 내가 매긴 개인 평점과는 별개예요.</p>
    <div className="flex flex-wrap gap-2">
      {reviewSites.map((site) => {
        const saved = links.get(site.name)
        const search = new URL('https://www.google.com/search')
        search.searchParams.set('q',`site:${site.scope} ${companyName.trim()} 리뷰`)
        return <a className="nr-secondary-link" key={site.name}
          href={saved ?? search.href} target="_blank" rel="noreferrer">
          <Icon icon={ExternalLink} />{site.name}{saved ? ' 리뷰 열기' : '에서 리뷰 찾기'}
        </a>
      })}
    </div>
  </section>
