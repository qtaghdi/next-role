const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const syllableStart = 0xac00
const syllablesPerInitial = 588
const words = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[\u1100-\u1112]/g, (letter) => initials[letter.charCodeAt(0)-0x1100])
  .match(/[\p{L}\p{N}]+/gu) ?? []

export const indexApplicationFields = (fields: (string | null)[]) =>
  fields.map((value) => words(value ?? '').join('')).filter(Boolean)

export const compileApplicationSearch = (query: string) => {
  const terms = words(query).map((term) => new RegExp(Array.from(term,(letter) => {
    const index = initials.indexOf(letter)
    if (index === -1) return letter
    const start = syllableStart + index*syllablesPerInitial
    return `[${letter}${String.fromCharCode(start)}-${String.fromCharCode(start+syllablesPerInitial-1)}]`
  }).join(''), 'u'))
  return (fields: string[]) => terms.every((term) => fields.some((field) => term.test(field)))
}
