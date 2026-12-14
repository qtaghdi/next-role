import { expect, it } from 'vitest'
import { compileApplicationSearch,indexApplicationFields } from './application-search'

const fields = indexApplicationFields(['카카오 모빌리티','프론트엔드 개발자 (React)','서울특별시','Web Frontend', '병역 특례'])
const matches = (query: string) => compileApplicationSearch(query)(fields)

it('matches Korean initials, mixed syllables and multiple terms over separate fields',() => {
  expect(matches('ㅋㅋㅇㅁㅂㄹㅌ')).toBe(true)
  expect(matches('카ㅋ ㅍㄹㅌ 서울')).toBe(true)
  expect(matches('ㄱㅂㅈ 반도체')).toBe(false)
  expect(matches('ㅌㅣ')).toBe(true)
})

it('normalizes whitespace, width, decomposition and English case',() => {
  expect(matches('  REACT  ｆｒｏｎｔｅｎｄ ')).toBe(true)
  expect(matches('병역특례')).toBe(true)
  expect(matches('서울특별시'.normalize('NFD'))).toBe(true)
  expect(matches('📌')).toBe(true)
})
