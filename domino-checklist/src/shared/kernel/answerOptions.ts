/** Closed option outcome vocabulary of the v2 answer model (migration 007). */
export const ANSWER_OUTCOMES = ['favorable', 'unfavorable', 'not_applicable', 'informative'] as const
export type AnswerOutcome = (typeof ANSWER_OUTCOMES)[number]

export type AnswerCredit = 'full' | 'zero' | 'excluded'

/** The only legal credit rules for each outcome; every other pairing is invalid. */
export const ANSWER_CREDITS_BY_OUTCOME: Readonly<Record<AnswerOutcome, readonly AnswerCredit[]>> = {
  favorable: ['full'],
  unfavorable: ['zero'],
  not_applicable: ['excluded'],
  informative: ['excluded', 'full'],
}

export function isAnswerOutcome(value: unknown): value is AnswerOutcome {
  return ANSWER_OUTCOMES.some((outcome) => outcome === value)
}

export function isAnswerCreditForOutcome(outcome: AnswerOutcome, credit: unknown): credit is AnswerCredit {
  const allowed: readonly AnswerCredit[] | undefined = ANSWER_CREDITS_BY_OUTCOME[outcome]
  return allowed?.some((candidate) => candidate === credit) === true
}
