import { describe,expect,it } from 'vitest'
import { decidedOutcome } from './outcome-summary'

describe('decided outcome ring', () => {
  it('does not present missing outcomes as zero percent', () => {
    expect(decidedOutcome({passed:0,failed:0})).toEqual({total:0,rate:null})
  })
  it('distinguishes zero passes from all passes and uses exact shares for the arcs', () => {
    expect(decidedOutcome({passed:0,failed:3})).toEqual({total:3,rate:0})
    expect(decidedOutcome({passed:2,failed:0})).toEqual({total:2,rate:100})
    expect(decidedOutcome({passed:5,failed:3})).toEqual({total:8,rate:62.5})
  })
})
