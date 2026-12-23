import type { SupabaseClient } from '@supabase/supabase-js'
import { TEMPLATE_AREAS, type TemplateArea } from '../templates/templatesClient'

export type InspectionHistoryFilter = {
  readonly area?: TemplateArea
  readonly from?: string
  readonly to?: string
  readonly workerId?: string
}

export type InspectionHistoryAnswer = {
  readonly result: 'conforme' | 'no_conforme'
  readonly observation: string | null
}

export type InspectionHistoryAttempt = {
  readonly workerId: string
  readonly assignmentId: string
  readonly attemptId: string
  readonly attemptNo: number
  readonly templateVersionId: string
  readonly title: string
  readonly area: TemplateArea
  readonly version: number
  readonly items: readonly string[]
  readonly answers: readonly InspectionHistoryAnswer[]
  readonly status: 'submitted'
  readonly submittedAt: string
}

export type InspectionHistoryResult =
  | { readonly ok: true; readonly data: readonly InspectionHistoryAttempt[] }
  | { readonly ok: false; readonly reason: 'unauthorized' | 'unavailable'; readonly message: string }

export type InspectionHistoryClient = {
  list(filter?: InspectionHistoryFilter): Promise<InspectionHistoryResult>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const DENIED = { ok: false, reason: 'unauthorized', message: 'No tienes permiso para consultar este historial.' } as const
const UNAVAILABLE = { ok: false, reason: 'unavailable', message: 'No se pudo cargar el historial. Inténtalo de nuevo.' } as const

function identifier(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

function parseAttempt(row: unknown): InspectionHistoryAttempt | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const {
    worker_id: workerId, assignment_id: assignmentId, attempt_id: attemptId,
    attempt_no: attemptNo, template_version_id: templateVersionId, title, area,
    version, items, answers, status, submitted_at: submittedAt,
  } = row as Record<string, unknown>
  if (!identifier(workerId) || !identifier(assignmentId) || !identifier(attemptId) || !identifier(templateVersionId)) return null
  if (typeof attemptNo !== 'number' || !Number.isInteger(attemptNo) || attemptNo < 1) return null
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (typeof title !== 'string' || !title.trim()) return null
  const knownArea = TEMPLATE_AREAS.find((candidate) => candidate === area)
  if (!knownArea) return null
  if (!Array.isArray(items) || !items.every((item) => typeof item === 'string' && item.trim())) return null
  if (!Array.isArray(answers) || answers.length !== items.length) return null
  if (status !== 'submitted' || typeof submittedAt !== 'string' || !INSTANT.test(submittedAt)
    || !Number.isFinite(Date.parse(submittedAt))) return null

  const mappedAnswers: InspectionHistoryAnswer[] = []
  for (const answer of answers) {
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return null
    const { result, observation } = answer as Record<string, unknown>
    if (result !== 'conforme' && result !== 'no_conforme') return null
    if (observation !== null && typeof observation !== 'string') return null
    mappedAnswers.push({ result, observation })
  }
  return {
    workerId, assignmentId, attemptId, attemptNo, templateVersionId, title,
    area: knownArea, version, items, answers: mappedAnswers, status, submittedAt,
  }
}

export function createInspectionHistoryClient(client: SupabaseClient): InspectionHistoryClient {
  return {
    async list(filter = {}) {
      try {
        const args = {
          p_area: filter.area ?? null,
          p_from: filter.from ?? null,
          p_to: filter.to ?? null,
          p_worker_id: filter.workerId ?? null,
        }
        const pageSize = 1000
        const seen = new Set<string>()
        let total: number | undefined
        const attempts: InspectionHistoryAttempt[] = []
        do {
          const offset = attempts.length
          const { data, error, count } = await client
            .rpc('checklist_inspection_history', args, { count: 'exact' })
            .order('submitted_at', { ascending: false })
            .order('attempt_id', { ascending: false })
            .range(offset, offset + pageSize - 1)
          if (error) return error.code === '42501' ? DENIED : UNAVAILABLE
          if (!Array.isArray(data) || count === null || !Number.isSafeInteger(count)) return UNAVAILABLE
          total ??= count
          if (count !== total || offset + data.length > total) return UNAVAILABLE
          if (!data.length && offset < total) return UNAVAILABLE
          for (const row of data) {
            const attempt = parseAttempt(row)
            if (!attempt || seen.has(attempt.attemptId)) return UNAVAILABLE
            seen.add(attempt.attemptId)
            attempts.push(attempt)
          }
        } while (attempts.length < total)
        return { ok: true, data: attempts }
      } catch {
        return UNAVAILABLE
      }
    },
  }
}
