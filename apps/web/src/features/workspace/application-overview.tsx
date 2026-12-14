import { ExternalLink, Star } from 'lucide-react'
import { useState } from 'react'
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

const reviewScore = (value: string) => /^(?:[1-4](?:\.[0-9])?|5(?:\.0)?)$/.test(value) ? Number(value) : null

const reviewFromLine = (line: string) => {
  const scoreLine = /^기업 리뷰 평점: (\S+) (https:\/\/\S+)\s*$/.exec(line)
  if (scoreLine) {
    const link = reviewLink(scoreLine[2])
    const score = reviewScore(scoreLine[1])
    return link && score !== null ? {...link,score} : null
  }
  const match = /^기업 리뷰:\s*(https:\/\/\S+)\s*$/.exec(line)
  const link = match && reviewLink(match[1])
  return link ? {...link,score:null} : null
}

export const withoutReviewLinks = (notes: string | null) =>
  (notes ?? '').split(/\r?\n/).filter((line) => !reviewFromLine(line)).join('\n').trim()

export const saveCompanyReviewLinks = (notes: string | null, values: Pick<FormData,'get'>) => {
  const kept = withoutReviewLinks(notes)
  const lines = reviewSites.flatMap((site) => {
    const value = String(values.get(site.field) ?? '').trim()
    const rawScore = String(values.get(`${site.field}_score`) ?? '').trim()
    const score = reviewScore(rawScore)
    if (rawScore && score === null) throw new Error(`${site.name} 평점은 1~5 사이의 숫자를 소수점 한 자리까지 입력하세요.`)
    if (!value && !rawScore) return []
    const review = reviewLink(value)
    if (!review || review.name!==site.name) throw new Error(`${site.name}의 회사 리뷰 페이지 주소를 입력하세요.`)
    return [score === null ? `기업 리뷰: ${review.url}` : `기업 리뷰 평점: ${score} ${review.url}`]
  })
  return [kept,...lines].filter(Boolean).join('\n') || null
}

type Review = {url: string; score: number | null}

const CompanyReviewField = ({site, review}: {site: typeof reviewSites[number]; review?: Review}) => {
  const [score,setScore] = useState(review?.score?.toString() ?? '')
  return <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_9rem]">
    <Field name={site.field} label={`${site.name} 리뷰 링크`} type="text" inputMode="url" maxLength={2048}
      defaultValue={review?.url} onChange={() => setScore('')} />
    <Field name={`${site.field}_score`} label={`${site.name} 평점 (5점)`} inputMode="decimal" maxLength={3}
      value={score} onChange={(event) => setScore(event.currentTarget.value)} />
  </div>
}

export const CompanyReviewFields = ({reviews}: {reviews: ReadonlyMap<string,Review>}) =>
  <Fold title="회사 리뷰와 평점">
    <div className="grid gap-3">
      <p className="text-sm text-muted">리뷰 원문 주소와 직접 확인한 점수를 기록할 수 있어요. 평점은 선택이고, 자동으로 갱신되지 않아요.</p>
      {reviewSites.map((site) => <CompanyReviewField key={site.field} site={site} review={reviews.get(site.name)} />)}
    </div>
  </Fold>

export const parseApplicationOverview = (notes: string | null, checklist: string[]) => {
  const allLines = (notes ?? '').trim().split(/\r?\n/)
  const hasImportMarker = allLines.some((line) => /^이관 전 상태: .+/.test(line))
  const labels = new Set(checklist.map((label) => label.trim()))
  const original: string[] = []
  const overview: string[] = []
  const facts: Record<string,string> = {}
  const reviews = new Map<string,Review>()
  for (const line of allLines) {
    const link = reviewFromLine(line)
    if (link) {
      reviews.set(link.name,{url:link.url,score:link.score})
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
    reviews,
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

export const CompanyReviews = ({ companyName,reviews }: { companyName: string; reviews: ReadonlyMap<string,Review> }) =>
  <section className="nr-reading-section" aria-label="회사 리뷰">
    <SectionHeading title="회사 리뷰" icon={Star} />
    <p className="text-sm text-muted">원문을 열어 리뷰를 확인해요. 기록한 외부 평점은 개인 평점과 별개예요.</p>
    <ul className="nr-version-list divide-y divide-line">
      {reviewSites.map((site) => {
        const saved = reviews.get(site.name)
        const search = new URL('https://www.google.com/search')
        search.searchParams.set('q',`site:${site.scope} ${companyName.trim()} 리뷰`)
        return <li key={site.name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
          <div className="min-w-0 text-sm"><strong>{site.name}</strong>
            <p className="text-xs text-muted">{saved?.score != null
              ? `확인한 평점 ${saved.score.toFixed(1)} / 5 · 직접 기록` : saved ? '링크 저장됨 · 기록한 평점 없음' : '연결한 리뷰 없음'}</p>
          </div>
          <a className="nr-secondary-link" href={saved?.url ?? search.href} target="_blank" rel="noreferrer">
            <Icon icon={ExternalLink} />{site.name}{saved ? ' 리뷰 열기' : '에서 리뷰 찾기'}
          </a>
        </li>
      })}
    </ul>
  </section>
