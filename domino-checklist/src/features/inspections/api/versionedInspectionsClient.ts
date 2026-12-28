import type { SupabaseClient } from '@supabase/supabase-js'
import { isAnswerOutcome, type AnswerOutcome } from '../../../shared/kernel/answerOptions'
import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import { parseWorkerAssignment, type WorkerAssignment } from '../../../shared/kernel/workerAssignment'
import {
  parseVersionedAuditResult,
  parseVersionedStoredAnswers,
  type VersionedAuditResult,
  type VersionedStoredAnswer,
} from './versionedInspectionSnapshot'

export type VersionedInspectionsFailureReason =
  | 'unauthorized'
  | 'stale'
  | 'invalid'
  | 'already-submitted'
  | 'wrong-lane'
  | 'unsupported'
  | 'unconfirmed'

export type VersionedInspectionsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: VersionedInspectionsFailureReason }

export type VersionedPendingAssignment =
  | (WorkerAssignment & { readonly answerSchema: 1 })
  | (WorkerAssignment & { readonly answerSchema: 2 })

export type VersionedInspectionOption = {
  readonly id: string
  readonly label: string
  readonly outcome: AnswerOutcome
}

export type VersionedInspectionQuestion = {
  readonly id: string
  readonly prompt: string
  readonly options: readonly VersionedInspectionOption[]
}

type VersionedInspectionMetadata = {
  readonly id: string
  readonly title: string
  readonly area: WorkerAssignment['area']
  readonly version: number
  /** Calendar date `YYYY-MM-DD`; never converted to an instant. */
  readonly dueOn: string
  readonly templateVersionId: string
  readonly attemptId: string | null
  readonly submittedAt: string | null
}

export type VersionedOpenedInspectionV1 = VersionedInspectionMetadata & {
  readonly answerSchema: 1
  readonly items: readonly string[]
}

export type VersionedOpenedInspectionV2 = VersionedInspectionMetadata & {
  readonly answerSchema: 2
  readonly questions: readonly VersionedInspectionQuestion[]
  readonly answers: readonly VersionedStoredAnswer[] | null
  readonly auditResult: VersionedAuditResult | null
}

export type VersionedOpenedInspection =
  | VersionedOpenedInspectionV1
  | VersionedOpenedInspectionV2

export type VersionedInspectionAnswerInput = {
  readonly question_id: string
  readonly option_id: string
  readonly observation: string | null
}

export type VersionedSubmitInspectionInput = {
  readonly assignmentId: string
  readonly answers: readonly VersionedInspectionAnswerInput[]
}

export type VersionedSubmittedInspection = { readonly id: string }

export type VersionedInspectionsClient = {
  listPending(): Promise<VersionedInspectionsResult<readonly VersionedPendingAssignment[]>>
  open(assignmentId: string): Promise<VersionedInspectionsResult<VersionedOpenedInspection>>
  submit(input: VersionedSubmitInspectionInput): Promise<VersionedInspectionsResult<VersionedSubmittedInspection>>
}

const UNCONFIRMED = { ok: false, reason: 'unconfirmed' } as const
const INVALID = { ok: false, reason: 'invalid' } as const
const PENDING_PAGE_SIZE = 100
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/
const BLANK = /^[\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$/
const V1_OPEN_KEYS = [
  'id', 'title', 'area', 'version', 'due_on', 'template_version_id', 'attempt_id', 'submitted_at', 'answer_schema', 'items',
] as const
const V2_OPEN_KEYS = [
  'id', 'title', 'area', 'version', 'due_on', 'template_version_id', 'attempt_id', 'submitted_at', 'answer_schema',
  'questions', 'answers', 'audit_result',
] as const
const ANSWER_INPUT_KEYS = ['question_id', 'option_id', 'observation'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && !BLANK.test(value)
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

function canonicalUuid(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function failure(code: string): VersionedInspectionsResult<never> {
  switch (code) {
    case '42501': return { ok: false, reason: 'unauthorized' }
    case 'P0002': return { ok: false, reason: 'stale' }
    case '22023': return { ok: false, reason: 'invalid' }
    case '23505': return { ok: false, reason: 'already-submitted' }
    case '55000': return { ok: false, reason: 'wrong-lane' }
    case 'PGRST202': return { ok: false, reason: 'unsupported' }
    default: return UNCONFIRMED
  }
}

function parsePendingRow(row: unknown): VersionedPendingAssignment | null {
  if (!isRecord(row)) return null
  const assignment = parseWorkerAssignment(row)
  if (!assignment) return null
  const schema = row.answer_schema
  if (schema !== 1 && schema !== 2) return null
  return schema === 1 ? { ...assignment, answerSchema: 1 } : { ...assignment, answerSchema: 2 }
}

function parseAttempt(raw: Record<string, unknown>): Pick<VersionedInspectionMetadata, 'attemptId' | 'submittedAt'> | null {
  const rawAttemptId = raw.attempt_id
  const rawSubmittedAt = raw.submitted_at
  if (rawAttemptId === null && rawSubmittedAt === null) return { attemptId: null, submittedAt: null }
  const attemptId = canonicalUuid(rawAttemptId)
  if (!attemptId) return null
  if (typeof rawSubmittedAt !== 'string' || !INSTANT_PATTERN.test(rawSubmittedAt)
    || !Number.isFinite(Date.parse(rawSubmittedAt))) return null
  return { attemptId, submittedAt: rawSubmittedAt }
}

function parseQuestions(value: unknown): VersionedInspectionQuestion[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const questions: VersionedInspectionQuestion[] = []
  const seenQuestions = new Set<string>()
  for (const rawQuestion of value) {
    if (!isRecord(rawQuestion) || !exactKeys(rawQuestion, ['id', 'prompt', 'options'])) return null
    const id = canonicalUuid(rawQuestion.id)
    if (!id || seenQuestions.has(id)) return null
    const prompt = rawQuestion.prompt
    if (!hasText(prompt)) return null
    const rawOptions = rawQuestion.options
    if (!Array.isArray(rawOptions) || rawOptions.length === 0) return null
    const options: VersionedInspectionOption[] = []
    const seenOptions = new Set<string>()
    for (const rawOption of rawOptions) {
      if (!isRecord(rawOption) || !exactKeys(rawOption, ['id', 'label', 'outcome'])) return null
      const optionId = canonicalUuid(rawOption.id)
      if (!optionId || seenOptions.has(optionId)) return null
      const label = rawOption.label
      const outcome = rawOption.outcome
      if (!hasText(label) || !isAnswerOutcome(outcome)) return null
      seenOptions.add(optionId)
      options.push({ id: optionId, label, outcome })
    }
    seenQuestions.add(id)
    questions.push({ id, prompt, options })
  }
  return questions
}

function parseOpened(row: unknown, requestedId: string): VersionedOpenedInspection | null {
  if (!isRecord(row)) return null
  const schema = row.answer_schema
  if (schema !== 1 && schema !== 2) return null
  if (!exactKeys(row, schema === 1 ? V1_OPEN_KEYS : V2_OPEN_KEYS)) return null
  const assignment = parseWorkerAssignment(row)
  if (!assignment) return null
  const id = canonicalUuid(row.id)
  if (!id || id !== requestedId) return null
  const templateVersionId = canonicalUuid(row.template_version_id)
  if (!templateVersionId) return null
  const attempt = parseAttempt(row)
  if (!attempt) return null
  const metadata: VersionedInspectionMetadata = {
    id,
    title: assignment.title,
    area: assignment.area,
    version: assignment.version,
    dueOn: assignment.dueOn,
    templateVersionId,
    ...attempt,
  }
  if (schema === 1) {
    const rawItems = row.items
    if (!Array.isArray(rawItems)) return null
    const items: string[] = []
    for (const item of rawItems) {
      if (!hasText(item)) return null
      items.push(item)
    }
    return { answerSchema: 1, ...metadata, items }
  }
  const questions = parseQuestions(row.questions)
  if (!questions) return null
  const rawAnswers = row.answers
  const rawAudit = row.audit_result
  if (attempt.attemptId === null) {
    if (rawAnswers !== null || rawAudit !== null) return null
    return { answerSchema: 2, ...metadata, questions, answers: null, auditResult: null }
  }
  if (rawAnswers === null) return null
  const answers = parseVersionedStoredAnswers(rawAnswers)
  if (!answers || answers.length !== questions.length) return null
  for (const [index, question] of questions.entries()) {
    const answer = answers[index]
    if (answer.question_id !== question.id || answer.prompt !== question.prompt) return null
    const option = question.options.find((candidate) => candidate.id === answer.option_id)
    if (!option || option.label !== answer.label || option.outcome !== answer.outcome) return null
  }
  const auditResult = parseVersionedAuditResult(rawAudit)
  if (auditResult === undefined) return null
  return { answerSchema: 2, ...metadata, questions, answers, auditResult }
}

type PreparedSubmit = {
  readonly assignmentId: string
  readonly answers: readonly VersionedInspectionAnswerInput[]
}

function prepareSubmit(input: unknown): PreparedSubmit | null {
  if (!isRecord(input)) return null
  const assignment = input.assignmentId
  if (!isUuid(assignment)) return null
  const rawAnswers = input.answers
  if (!Array.isArray(rawAnswers) || rawAnswers.length === 0) return null
  const seen = new Set<string>()
  const answers: VersionedInspectionAnswerInput[] = []
  for (const raw of rawAnswers) {
    if (!isRecord(raw) || !exactKeys(raw, ANSWER_INPUT_KEYS)) return null
    const rawQuestionId = raw.question_id
    const rawOptionId = raw.option_id
    if (!isUuid(rawQuestionId) || !isUuid(rawOptionId)) return null
    const questionId = rawQuestionId.toLowerCase()
    if (seen.has(questionId)) return null
    const observation = raw.observation
    if (observation !== null && typeof observation !== 'string') return null
    seen.add(questionId)
    answers.push({ question_id: rawQuestionId, option_id: rawOptionId, observation })
  }
  return { assignmentId: assignment, answers }
}

/** Uses the signed-in SDK instance; PostgreSQL, not this adapter, authorizes every call. */
export function createVersionedInspectionsClient(client: SupabaseClient): VersionedInspectionsClient {
  return {
    async listPending() {
      try {
        const pending: VersionedPendingAssignment[] = []
        const seen = new Set<string>()
        let expected: number | null = null
        let from = 0
        for (;;) {
          const { data, error, count } = await client
            .rpc('checklist_inspection_v2_pending', undefined, { count: 'exact' })
            .order('due_on', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PENDING_PAGE_SIZE - 1)
          if (error) return failure(error.code)
          if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return UNCONFIRMED
          if (expected === null) expected = count
          if (count !== expected) return UNCONFIRMED
          if (!Array.isArray(data) || data.length > PENDING_PAGE_SIZE) return UNCONFIRMED
          for (const row of data) {
            const assignment = parsePendingRow(row)
            if (!assignment) return UNCONFIRMED
            const key = assignment.id.toLowerCase()
            if (seen.has(key)) return UNCONFIRMED
            seen.add(key)
            pending.push(assignment)
          }
          if (pending.length > expected) return UNCONFIRMED
          if (pending.length === expected) return { ok: true, data: pending }
          if (data.length < PENDING_PAGE_SIZE) return UNCONFIRMED
          from += PENDING_PAGE_SIZE
        }
      } catch {
        return UNCONFIRMED
      }
    },

    async open(assignmentId) {
      const requestedId = canonicalUuid(assignmentId)
      if (!requestedId) return INVALID
      try {
        const { data, error } = await client.rpc('checklist_inspection_v2_open', {
          p_assignment_id: assignmentId,
        })
        if (error) return failure(error.code)
        const opened = parseOpened(data, requestedId)
        if (!opened) return UNCONFIRMED
        return { ok: true, data: opened }
      } catch {
        return UNCONFIRMED
      }
    },

    async submit(input) {
      const prepared = prepareSubmit(input)
      if (!prepared) return INVALID
      try {
        // One v2 POST only; the SDK never retries and there is no legacy fallback.
        const { data, error } = await client.rpc('checklist_inspection_v2_submit', {
          p_assignment_id: prepared.assignmentId,
          p_answers: prepared.answers,
        })
        if (error) return failure(error.code)
        const id = canonicalUuid(data)
        if (!id) return UNCONFIRMED
        return { ok: true, data: { id } }
      } catch {
        return UNCONFIRMED
      }
    },
  }
}
