import type { SupabaseClient } from '@supabase/supabase-js'
import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import { TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import type {
  InspectionHistoryAnswer,
  InspectionHistoryAttempt,
  InspectionHistoryFilter,
} from './inspectionHistoryClient'
import {
  parseVersionedAuditResult,
  parseVersionedStoredAnswers,
  type VersionedAuditResult,
  type VersionedStoredAnswer,
} from './versionedInspectionSnapshot'

export type VersionedInspectionHistoryAttemptV1 = InspectionHistoryAttempt & {
  readonly answerSchema: 1
  readonly auditResult: null
}

export type VersionedInspectionHistoryAttemptV2 = Omit<InspectionHistoryAttempt, 'answers'> & {
  readonly answers: readonly VersionedStoredAnswer[]
  readonly answerSchema: 2
  readonly auditResult: VersionedAuditResult | null
}

export type VersionedInspectionHistoryAttempt =
  | VersionedInspectionHistoryAttemptV1
  | VersionedInspectionHistoryAttemptV2

export type VersionedInspectionHistoryFailureReason = 'unauthorized' | 'unsupported' | 'unavailable'

export type VersionedInspectionHistoryResult =
  | { readonly ok: true; readonly data: readonly VersionedInspectionHistoryAttempt[] }
  | {
    readonly ok: false
    readonly reason: VersionedInspectionHistoryFailureReason
    readonly message: string
  }

export type VersionedInspectionHistoryDetailResult =
  | { readonly ok: true; readonly data: VersionedInspectionHistoryAttempt }
  | { readonly ok: false; readonly reason: 'missing' | VersionedInspectionHistoryFailureReason }

export type VersionedInspectionHistoryClient = {
  list(filter?: InspectionHistoryFilter): Promise<VersionedInspectionHistoryResult>
}

export type VersionedInspectionHistoryDetailClient = {
  read(attemptId: string): Promise<VersionedInspectionHistoryDetailResult>
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const PAGE_SIZE = 1000
const EXACT_READ_LIMIT = 2
const DENIED = {
  ok: false,
  reason: 'unauthorized',
  message: 'No tienes permiso para consultar este historial.',
} as const
const UNSUPPORTED = {
  ok: false,
  reason: 'unsupported',
  message: 'El historial versionado no está disponible en este servidor.',
} as const
const UNAVAILABLE = {
  ok: false,
  reason: 'unavailable',
  message: 'No se pudo cargar el historial. Inténtalo de nuevo.',
} as const
const MISSING_DETAIL = { ok: false, reason: 'missing' } as const
const UNAVAILABLE_DETAIL = { ok: false, reason: 'unavailable' } as const
const UNAUTHORIZED_DETAIL = { ok: false, reason: 'unauthorized' } as const
const UNSUPPORTED_DETAIL = { ok: false, reason: 'unsupported' } as const
const ROW_KEYS = [
  'worker_id', 'assignment_id', 'attempt_id', 'attempt_no', 'template_version_id',
  'title', 'area', 'version', 'items', 'answers', 'status', 'submitted_at',
  'answer_schema', 'audit_result',
] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

function parseItems(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  if (!value.every((item) => typeof item === 'string' && item.trim().length > 0)) return null
  return value
}

type AttemptMetadata = Omit<
  InspectionHistoryAttempt,
  'answers'
> & {
  readonly items: readonly string[]
}

function parseMetadata(row: Record<string, unknown>): AttemptMetadata | null {
  const {
    worker_id: workerId, assignment_id: assignmentId, attempt_id: attemptId,
    attempt_no: attemptNo, template_version_id: templateVersionId, title, area,
    version, items, status, submitted_at: submittedAt,
  } = row
  if (!identifier(workerId) || !identifier(assignmentId) || !identifier(attemptId)
    || !identifier(templateVersionId)) return null
  if (typeof attemptNo !== 'number' || !Number.isInteger(attemptNo) || attemptNo < 1) return null
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (typeof title !== 'string' || !title.trim()) return null
  const knownArea = TEMPLATE_AREAS.find((candidate) => candidate === area)
  if (!knownArea) return null
  const parsedItems = parseItems(items)
  if (!parsedItems) return null
  if (status !== 'submitted' || typeof submittedAt !== 'string' || !INSTANT.test(submittedAt)
    || !Number.isFinite(Date.parse(submittedAt))) return null
  return {
    workerId,
    assignmentId,
    attemptId,
    attemptNo,
    templateVersionId,
    title,
    area: knownArea as TemplateArea,
    version,
    items: parsedItems,
    status: 'submitted',
    submittedAt,
  }
}

function parseLegacyAnswers(value: unknown, expectedLength: number): InspectionHistoryAnswer[] | null {
  if (!Array.isArray(value) || value.length !== expectedLength) return null
  const answers: InspectionHistoryAnswer[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const { result, observation } = raw as Record<string, unknown>
    if (result !== 'conforme' && result !== 'no_conforme') return null
    if (observation !== null && typeof observation !== 'string') return null
    answers.push({ result, observation })
  }
  return answers
}

function parseAttempt(row: unknown): VersionedInspectionHistoryAttempt | null {
  if (!isRecord(row) || !exactKeys(row, ROW_KEYS)) return null
  const schema = row.answer_schema
  if (schema !== 1 && schema !== 2) return null
  const metadata = parseMetadata(row)
  if (!metadata) return null
  if (schema === 1) {
    if (row.audit_result !== null) return null
    const answers = parseLegacyAnswers(row.answers, metadata.items.length)
    if (!answers) return null
    return { ...metadata, answers, answerSchema: 1, auditResult: null }
  }
  const answers = parseVersionedStoredAnswers(row.answers)
  if (!answers || answers.length !== metadata.items.length) return null
  for (const [index, answer] of answers.entries()) {
    if (metadata.items[index] !== answer.prompt) return null
  }
  const auditResult = parseVersionedAuditResult(row.audit_result)
  if (auditResult === undefined) return null
  return { ...metadata, answers, answerSchema: 2, auditResult }
}

function listFailure(code: string): VersionedInspectionHistoryResult {
  if (code === '42501') return DENIED
  if (code === 'PGRST202') return UNSUPPORTED
  return UNAVAILABLE
}

function detailFailure(code: string): VersionedInspectionHistoryDetailResult {
  if (code === '42501') return UNAUTHORIZED_DETAIL
  if (code === 'PGRST202') return UNSUPPORTED_DETAIL
  return UNAVAILABLE_DETAIL
}

/**
 * Uses the signed-in SDK instance against the dual-lane administrative read.
 * There is no legacy fallback, no local cache and no mutation.
 */
export function createVersionedInspectionHistoryClient(
  client: SupabaseClient,
): VersionedInspectionHistoryClient & VersionedInspectionHistoryDetailClient {
  return {
    async list(filter = {}) {
      try {
        const args = {
          p_area: filter.area ?? null,
          p_from: filter.from ?? null,
          p_to: filter.to ?? null,
          p_worker_id: filter.workerId ?? null,
        }
        const seen = new Set<string>()
        let total: number | undefined
        const attempts: VersionedInspectionHistoryAttempt[] = []
        do {
          const offset = attempts.length
          const { data, error, count } = await client
            .rpc('checklist_inspection_history_v2', args, { count: 'exact' })
            .order('submitted_at', { ascending: false })
            .order('attempt_id', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1)
          if (error) return listFailure(error.code)
          if (!Array.isArray(data) || typeof count !== 'number'
            || !Number.isSafeInteger(count) || count < 0) return UNAVAILABLE
          total ??= count
          if (count !== total || data.length > PAGE_SIZE || offset + data.length > total
            || (!data.length && offset < total)) return UNAVAILABLE
          for (const row of data) {
            const attempt = parseAttempt(row)
            if (!attempt) return UNAVAILABLE
            const key = attempt.attemptId.toLowerCase()
            if (seen.has(key)) return UNAVAILABLE
            seen.add(key)
            attempts.push(attempt)
          }
        } while (attempts.length < total)
        return { ok: true, data: attempts }
      } catch {
        return UNAVAILABLE
      }
    },

    async read(attemptId) {
      if (typeof attemptId !== 'string' || !UUID_PATTERN.test(attemptId)) return MISSING_DETAIL
      const normalizedId = attemptId.toLowerCase()
      try {
        const { data, error } = await client
          .rpc('checklist_inspection_history_v2', {
            p_area: null, p_from: null, p_to: null, p_worker_id: null,
          })
          .eq('attempt_id', normalizedId)
          .limit(EXACT_READ_LIMIT)
        if (error) return detailFailure(error.code)
        if (!Array.isArray(data)) return UNAVAILABLE_DETAIL
        if (data.length === 0) return MISSING_DETAIL
        if (data.length !== 1) return UNAVAILABLE_DETAIL
        const attempt = parseAttempt(data[0])
        if (!attempt || attempt.attemptId.toLowerCase() !== normalizedId) return UNAVAILABLE_DETAIL
        return { ok: true, data: { ...attempt, attemptId: normalizedId } }
      } catch {
        return UNAVAILABLE_DETAIL
      }
    },
  }
}
