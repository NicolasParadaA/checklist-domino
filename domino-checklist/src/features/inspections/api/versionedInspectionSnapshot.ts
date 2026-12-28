import {
  isAnswerCreditForOutcome,
  isAnswerOutcome,
  type AnswerCredit,
  type AnswerOutcome,
} from '../../../shared/kernel/answerOptions'
import { UUID_PATTERN } from '../../../shared/kernel/identifiers'

/** One stored v2 answer as produced by the immutable pinned evaluation (008/011). */
export type VersionedStoredAnswer = {
  readonly question_id: string
  readonly option_id: string
  readonly prompt: string
  readonly label: string
  readonly outcome: AnswerOutcome
  readonly credit: AnswerCredit
  readonly weight: number
  readonly observation: string | null
}

/** Stored v2 audit result; percentage and verdict are the original server values. */
export type VersionedAuditResult = {
  readonly earned_points: number
  readonly max_points: number
  readonly passing_percent: number
  readonly percentage: number | null
  readonly verdict: 'passed' | 'failed' | null
}

const STORED_ANSWER_KEYS = [
  'question_id', 'option_id', 'prompt', 'label', 'outcome', 'credit', 'weight', 'observation',
] as const
const AUDIT_RESULT_KEYS = [
  'earned_points', 'max_points', 'passing_percent', 'percentage', 'verdict',
] as const
const MAX_WEIGHT = 2147483647
const BLANK = /^[\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && !BLANK.test(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function canonicalUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value.toLowerCase() : null
}

function isPointTotal(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Parses one stored v2 answer snapshot, preserving exact text and canonical UUIDs. */
export function parseVersionedStoredAnswer(value: unknown): VersionedStoredAnswer | null {
  if (!isRecord(value) || !exactKeys(value, STORED_ANSWER_KEYS)) return null
  const questionId = canonicalUuid(value.question_id)
  const optionId = canonicalUuid(value.option_id)
  if (!questionId || !optionId) return null
  const prompt = value.prompt
  const label = value.label
  if (!hasText(prompt) || !hasText(label)) return null
  const outcome = value.outcome
  const credit = value.credit
  if (!isAnswerOutcome(outcome) || !isAnswerCreditForOutcome(outcome, credit)) return null
  const weight = value.weight
  if (typeof weight !== 'number' || !Number.isInteger(weight) || weight < 0 || weight > MAX_WEIGHT) {
    return null
  }
  const observation = value.observation
  if (observation !== null && typeof observation !== 'string') return null
  if (outcome === 'unfavorable' && !hasText(observation)) return null
  return {
    question_id: questionId,
    option_id: optionId,
    prompt,
    label,
    outcome,
    credit,
    weight,
    observation,
  }
}

/** Parses an ordered stored v2 answer list, rejecting malformed or duplicate identities. */
export function parseVersionedStoredAnswers(value: unknown): readonly VersionedStoredAnswer[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const answers: VersionedStoredAnswer[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    const answer = parseVersionedStoredAnswer(raw)
    if (!answer || seen.has(answer.question_id)) return null
    seen.add(answer.question_id)
    answers.push(answer)
  }
  return answers
}

/**
 * Parses the stored v2 audit object. `null` is the valid SQL null for a
 * disabled audit; `undefined` marks every malformed value (including absence).
 * Stored percentage and verdict stay authoritative and are never recomputed.
 */
export function parseVersionedAuditResult(value: unknown): VersionedAuditResult | null | undefined {
  if (value === null) return null
  if (!isRecord(value) || !exactKeys(value, AUDIT_RESULT_KEYS)) return undefined
  const earned = value.earned_points
  const max = value.max_points
  const passing = value.passing_percent
  const percentage = value.percentage
  const verdict = value.verdict
  if (!isPointTotal(earned) || !isPointTotal(max) || earned > max) return undefined
  if (typeof passing !== 'number' || !Number.isFinite(passing) || passing < 0 || passing > 100) {
    return undefined
  }
  if (max === 0) {
    if (percentage !== null || verdict !== null) return undefined
    return { earned_points: earned, max_points: max, passing_percent: passing, percentage: null, verdict: null }
  }
  if (typeof percentage !== 'number' || !Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
    return undefined
  }
  if (verdict !== 'passed' && verdict !== 'failed') return undefined
  return { earned_points: earned, max_points: max, passing_percent: passing, percentage, verdict }
}
