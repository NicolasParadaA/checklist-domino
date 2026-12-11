import type { SupabaseClient } from '@supabase/supabase-js'
import { parseWorkerAssignment, type WorkerAssignment } from '../assignments/assignmentsClient'

/** One positional answer: its array index is the answer for the item at that position. */
export type InspectionAnswerResult = 'conforme' | 'no_conforme'

export type InspectionAnswer = {
  readonly result: InspectionAnswerResult
  readonly observation: string | null
}

/** The assignment's own pinned version, with the metadata of an already sent attempt. */
export type OpenedInspection = {
  readonly id: string
  readonly title: string
  readonly area: WorkerAssignment['area']
  readonly version: number
  /** Calendar date `YYYY-MM-DD`; never converted to an instant. */
  readonly dueOn: string
  /** The exact published version the assignment pinned. */
  readonly templateVersionId: string
  /** Frozen order and exact text of that version's items. */
  readonly items: readonly string[]
  readonly attemptId: string | null
  readonly submittedAt: string | null
}

export type SubmitInspectionInput = {
  readonly assignmentId: string
  readonly answers: readonly InspectionAnswer[]
}

export type SubmittedInspection = { readonly id: string }

type FailureReason = 'unauthorized' | 'stale' | 'invalid' | 'already-submitted' | 'unconfirmed'
export type InspectionsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: FailureReason }

export type InspectionsClient = {
  listPending(): Promise<InspectionsResult<readonly WorkerAssignment[]>>
  open(assignmentId: string): Promise<InspectionsResult<OpenedInspection>>
  submit(input: SubmitInspectionInput): Promise<InspectionsResult<SubmittedInspection>>
}

const UNCONFIRMED = { ok: false, reason: 'unconfirmed' } as const
const PENDING_PAGE_SIZE = 100
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** PostgREST serializes `timestamptz` as a zoned instant; this is not a calendar date. */
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** Both attempt fields are written together, so a half-populated attempt is malformed. */
function parseAttempt(row: Record<string, unknown>): Pick<OpenedInspection, 'attemptId' | 'submittedAt'> | null {
  const { attempt_id: attemptId, submitted_at: submittedAt } = row
  if (attemptId === null && submittedAt === null) return { attemptId: null, submittedAt: null }
  if (typeof attemptId !== 'string' || !UUID_PATTERN.test(attemptId)) return null
  if (typeof submittedAt !== 'string' || !INSTANT_PATTERN.test(submittedAt)) return null
  if (!Number.isFinite(Date.parse(submittedAt))) return null
  return { attemptId, submittedAt }
}

function parseOpened(row: unknown, assignmentId: string): OpenedInspection | null {
  const assignment = parseWorkerAssignment(row)
  // A document for any other assignment is never the one the worker asked to open.
  if (!assignment || assignment.id !== assignmentId) return null
  const { template_version_id: templateVersionId, items } = row as Record<string, unknown>
  if (typeof templateVersionId !== 'string' || !UUID_PATTERN.test(templateVersionId)) return null
  if (!Array.isArray(items)) return null
  const frozen: string[] = []
  for (const item of items) {
    // Keep the published text byte for byte; only reject a blank item.
    if (!nonblank(item)) return null
    frozen.push(item)
  }
  const attempt = parseAttempt(row as Record<string, unknown>)
  if (!attempt) return null
  return { ...assignment, templateVersionId, items: frozen, ...attempt }
}

function failure(code: string): InspectionsResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  // The assignment or its pinned published version is gone.
  if (code === 'P0002') return { ok: false, reason: 'stale' }
  if (code === '22023') return { ok: false, reason: 'invalid' }
  if (code === '23505') return { ok: false, reason: 'already-submitted' }
  return UNCONFIRMED
}

/** Uses the signed-in SDK instance; PostgreSQL, not this adapter, authorizes every call. */
export function createInspectionsClient(client: SupabaseClient): InspectionsClient {
  return {
    async listPending() {
      try {
        const pending: WorkerAssignment[] = []
        const seen = new Set<string>()
        let expected: number | null = null
        let from = 0
        for (;;) {
          // The exact count is what proves a configured result cap did not truncate.
          const { data, error, count } = await client
            .rpc('checklist_inspection_pending', undefined, { count: 'exact' })
            .order('due_on', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PENDING_PAGE_SIZE - 1)
          if (error) return failure(error.code)
          if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return UNCONFIRMED
          if (expected === null) expected = count
          // A count that moves between pages means the pending set changed mid-read.
          if (count !== expected) return UNCONFIRMED
          if (!Array.isArray(data) || data.length > PENDING_PAGE_SIZE) return UNCONFIRMED
          for (const row of data) {
            const assignment = parseWorkerAssignment(row)
            if (!assignment || seen.has(assignment.id)) return UNCONFIRMED
            seen.add(assignment.id)
            pending.push(assignment)
          }
          if (pending.length > expected) return UNCONFIRMED
          if (pending.length === expected) return { ok: true, data: pending }
          // A short page cannot satisfy the exact count, so it is not a complete list.
          if (data.length < PENDING_PAGE_SIZE) return UNCONFIRMED
          from += PENDING_PAGE_SIZE
        }
      } catch {
        return UNCONFIRMED
      }
    },

    async open(assignmentId) {
      try {
        const { data, error } = await client.rpc('checklist_inspection_open', {
          p_assignment_id: assignmentId,
        })
        if (error) return failure(error.code)
        const opened = parseOpened(data, assignmentId)
        if (!opened) return UNCONFIRMED
        return { ok: true, data: opened }
      } catch {
        return UNCONFIRMED
      }
    },

    async submit(input) {
      try {
        // One POST with positional answers; the SDK never retries, so a lost
        // response stays unconfirmed until the assignment is read back.
        const { data, error } = await client.rpc('checklist_inspection_submit', {
          p_assignment_id: input.assignmentId,
          p_answers: input.answers.map(({ result, observation }) => ({ result, observation })),
        })
        if (error) return failure(error.code)
        if (typeof data !== 'string' || !UUID_PATTERN.test(data)) return UNCONFIRMED
        return { ok: true, data: { id: data } }
      } catch {
        return UNCONFIRMED
      }
    },
  }
}
