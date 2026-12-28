import { describe, expect, it } from 'vitest'
import {
  ANSWER_CREDITS_BY_OUTCOME,
  isAnswerCreditForOutcome,
  isAnswerOutcome,
  type AnswerOutcome,
} from './answerOptions'

const outcomes: readonly AnswerOutcome[] = ['favorable', 'unfavorable', 'not_applicable', 'informative']

describe('shared answer option vocabulary', () => {
  it('exposes the exact closed outcome-to-credit mapping from the v2 schema', () => {
    expect(ANSWER_CREDITS_BY_OUTCOME).toEqual({
      favorable: ['full'],
      unfavorable: ['zero'],
      not_applicable: ['excluded'],
      informative: ['excluded', 'full'],
    })
    const credits = ['full', 'zero', 'excluded', 'partial', 'FULL', '', null, 0, undefined]
    for (const outcome of outcomes) {
      expect(isAnswerOutcome(outcome)).toBe(true)
      for (const credit of credits) {
        const allowed = ANSWER_CREDITS_BY_OUTCOME[outcome].some((candidate) => candidate === credit)
        expect(isAnswerCreditForOutcome(outcome, credit)).toBe(allowed)
      }
    }
  })

  it('rejects values outside the closed vocabulary', () => {
    for (const value of ['Favorable', 'passed', 'full', '', ' ', null, undefined, 1, {}, []]) {
      expect(isAnswerOutcome(value)).toBe(false)
    }
  })
})
