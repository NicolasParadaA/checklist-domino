import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import { nonblank } from '../../../shared/kernel/nonblank'
import {
  isAnswerCreditForOutcome,
  isAnswerOutcome,
  type AnswerCredit,
  type AnswerOutcome,
} from '../../../shared/kernel/answerOptions'

export type VersionedAnswerOption = {
  readonly id: string
  readonly label: string
  readonly outcome: AnswerOutcome
  readonly credit: AnswerCredit
}

export type VersionedAnswerQuestion = {
  readonly id: string
  readonly prompt: string
  readonly weight: number
  readonly options?: readonly VersionedAnswerOption[]
}

export type VersionedAnswerAudit =
  | { readonly enabled: true; readonly passing_percent: number }
  | { readonly enabled: false; readonly passing_percent: null }

export type VersionedAnswerDefinition = {
  readonly default_options: readonly VersionedAnswerOption[]
  readonly questions: readonly VersionedAnswerQuestion[]
  readonly audit: VersionedAnswerAudit
}

const MAX_WEIGHT = 2147483647

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasText(value: unknown): value is string {
  return nonblank(value) && nonblank(value.replaceAll('\u0085', ''))
}

function parseUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value.toLowerCase() : null
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function parseOptions(value: unknown): VersionedAnswerOption[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const options: VersionedAnswerOption[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!isRecord(raw) || !exactKeys(raw, ['id', 'label', 'outcome', 'credit'])) return null
    const id = parseUuid(raw.id)
    if (!id || seen.has(id)) return null
    seen.add(id)
    const label = raw.label
    if (!hasText(label)) return null
    const outcome = raw.outcome
    const credit = raw.credit
    if (!isAnswerOutcome(outcome) || !isAnswerCreditForOutcome(outcome, credit)) return null
    options.push({ id, label, outcome, credit })
  }
  return options
}

function parseQuestion(value: unknown): VersionedAnswerQuestion | null {
  if (!isRecord(value)) return null
  const keys = Object.keys(value)
  if (keys.some((key) => !['id', 'prompt', 'weight', 'options'].includes(key))) return null
  if (!['id', 'prompt', 'weight'].every((key) => Object.hasOwn(value, key))) return null
  const id = parseUuid(value.id)
  if (!id) return null
  const prompt = value.prompt
  if (!hasText(prompt)) return null
  const weight = value.weight
  if (typeof weight !== 'number' || !Number.isInteger(weight) || weight < 0 || weight > MAX_WEIGHT) return null
  if (!Object.hasOwn(value, 'options')) return { id, prompt, weight }
  const options = parseOptions(value.options)
  if (!options) return null
  return { id, prompt, weight, options }
}

function parseAudit(value: unknown): VersionedAnswerAudit | null {
  if (!isRecord(value) || !exactKeys(value, ['enabled', 'passing_percent'])) return null
  const enabled = value.enabled
  if (typeof enabled !== 'boolean') return null
  const threshold = value.passing_percent
  if (!enabled) return threshold === null ? { enabled: false, passing_percent: null } : null
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 0 || threshold > 100) return null
  return { enabled: true, passing_percent: threshold }
}

/** Whole-definition parser for the v2 answer model; returns null on any contract deviation. */
export function parseVersionedAnswerDefinition(value: unknown): VersionedAnswerDefinition | null {
  if (!isRecord(value) || !exactKeys(value, ['default_options', 'questions', 'audit'])) return null
  const defaultOptions = parseOptions(value.default_options)
  if (!defaultOptions) return null
  if (!Array.isArray(value.questions)) return null
  const questions: VersionedAnswerQuestion[] = []
  const seen = new Set<string>()
  for (const raw of value.questions) {
    const question = parseQuestion(raw)
    if (!question || seen.has(question.id)) return null
    seen.add(question.id)
    questions.push(question)
  }
  const audit = parseAudit(value.audit)
  if (!audit) return null
  return { default_options: defaultOptions, questions, audit }
}
