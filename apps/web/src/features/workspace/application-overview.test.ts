import { expect,it } from 'vitest'
import { parseApplicationOverview,saveCompanyReviewLinks,withoutReviewLinks } from './application-overview'

it('separates imported duplicates and metadata without changing the stored notes',() => {
  const original = '프론트엔드 공고 · 면접 방식 확인\n- [x] 공고 마감일 확인\n- [ ] 별도로 정리한 질문\n이관 전 상태: 검토 중\n기업 규모: 기타\n병특: 미확인\n이전 할 일: 지원 조건 확인'
  expect(parseApplicationOverview(original,['공고 마감일 확인'])).toEqual({
    note:'프론트엔드 공고 · 면접 방식 확인\n- [ ] 별도로 정리한 질문',
    imported:'- [x] 공고 마감일 확인\n이관 전 상태: 검토 중\n기업 규모: 기타\n병특: 미확인\n이전 할 일: 지원 조건 확인',
    facts:[{label:'남겨둔 할 일',value:'지원 조건 확인'}],
    reviews:new Map(),
  })
})

it('keeps manually written checklists when there are no legacy metadata markers',() => {
  const notes = '- [x] 공고 마감일 확인\n기업 규모: 문의 필요'
  expect(parseApplicationOverview(notes,['공고 마감일 확인'])).toMatchObject({note:notes,imported:'',facts:[]})
})

it('recognizes explicitly linked reviews without converting lookalike or unrelated links',() => {
  expect(parseApplicationOverview([
    '기업 리뷰: https://www.jobplanet.co.kr/companies/123/reviews',
    '기업 리뷰: https://www.teamblind.com/kr/company/Example/reviews',
    '기업 리뷰: https://www.teamblind.com.example.test/kr/company/Example/reviews',
    '기업 리뷰: https://www.teamblind.com/kr/',
  ].join('\n'),[])).toMatchObject({
    reviews:new Map([['잡플래닛',{url:'https://www.jobplanet.co.kr/companies/123/reviews',score:null}],['블라인드',{url:'https://www.teamblind.com/kr/company/Example/reviews',score:null}]]),
    note:'기업 리뷰: https://www.teamblind.com.example.test/kr/company/Example/reviews\n기업 리뷰: https://www.teamblind.com/kr/',
  })
})

it('edits review links independently without losing notes or imported text',() => {
  const before = '- [ ] 자료 준비\n이관 전 상태: 지원 예정\n기업 리뷰: https://www.jobplanet.co.kr/companies/123/reviews'
  const form = new FormData()
  form.set('blind_review_url','https://www.teamblind.com/kr/company/Example/reviews')
  const after = saveCompanyReviewLinks(withoutReviewLinks(before),form)
  expect(after).toBe('- [ ] 자료 준비\n이관 전 상태: 지원 예정\n기업 리뷰: https://www.teamblind.com/kr/company/Example/reviews')
  form.set('jobplanet_review_url','https://example.com/companies/123/reviews')
  expect(() => saveCompanyReviewLinks(before,form)).toThrow('잡플래닛의 회사 리뷰 페이지')
})


it('round-trips a manually recorded review score with its source, outside the overview',() => {
  const form = new FormData()
  form.set('jobplanet_review_url','https://www.jobplanet.co.kr/companies/123/reviews')
  form.set('jobplanet_review_url_score','4.2')
  const notes = saveCompanyReviewLinks('지원 전에 워라밸 확인',form)
  expect(notes).toBe('지원 전에 워라밸 확인\n기업 리뷰 평점: 4.2 https://www.jobplanet.co.kr/companies/123/reviews')
  expect(withoutReviewLinks(notes)).toBe('지원 전에 워라밸 확인')
  expect(parseApplicationOverview(notes,[]).reviews.get('잡플래닛')).toEqual({
    url:'https://www.jobplanet.co.kr/companies/123/reviews',score:4.2,
  })
  form.set('jobplanet_review_url_score','5.7')
  expect(() => saveCompanyReviewLinks(notes,form)).toThrow('1~5')
  form.set('jobplanet_review_url_score','4')
  form.delete('jobplanet_review_url')
  expect(() => saveCompanyReviewLinks(notes,form)).toThrow('회사 리뷰 페이지 주소')
})
