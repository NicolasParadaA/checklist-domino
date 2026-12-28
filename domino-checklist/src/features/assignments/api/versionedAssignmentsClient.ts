import type { SupabaseClient } from '@supabase/supabase-js'
import { nonblank } from '../../../shared/kernel/nonblank'
import { TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import {
  isFiniteCalendarDate,
  isUuidValue as isUuid,
} from '../model/versionedAssignmentRules'
import type { CreatedAssignment } from './assignmentsClient'

/** Published schema-2 version metadata as the administrator catalog exposes it. */
export type VersionedPublishedAssignment = {
  readonly id: string
  readonly templateId: string
  readonly version: number
  readonly title: string
  readonly area: TemplateArea
  readonly publishedAt: string
  readonly answerSchema: 2
}

export type VersionedAssignmentWorker = {
  readonly id: string
  readonly email: string | null
}

export type VersionedCreateAssignmentInput = {
  readonly versionId: string
  readonly workerId: string
  /** Calendar date `YYYY-MM-DD`; never converted to an instant. */
  readonly dueOn: string
  /** Client-held idempotency key; reused only when retrying the same intent. */
  readonly creationKey: string
}

export type VersionedAssignmentsFailureReason =
  | 'unauthorized'
  | 'missing'
  | 'invalid'
  | 'unsupported'
  | 'unavailable'

export type VersionedAssignmentsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: VersionedAssignmentsFailureReason }

export type VersionedAssignmentsClient = {
  listPublished(): Promise<VersionedAssignmentsResult<readonly VersionedPublishedAssignment[]>>
  listWorkers(): Promise<VersionedAssignmentsResult<readonly VersionedAssignmentWorker[]>>
  create(input: VersionedCreateAssignmentInput): Promise<VersionedAssignmentsResult<CreatedAssignment>>
}

const UNAVAILABLE = { ok: false, reason: 'unavailable' } as const
const INVALID = { ok: false, reason: 'invalid' } as const
const INSTANT_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/

function normalizedUuid(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null
}

function isInstant(value: unknown): value is string {
  return typeof value === 'string'
    && INSTANT_PATTERN.test(value)
    && Number.isFinite(Date.parse(value))
}

function failure(code: string | undefined): VersionedAssignmentsResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  // A missing published version, draft version or worker is a stale selection.
  if (code === 'P0002' || code === '40001') return { ok: false, reason: 'missing' }
  if (code === '22023') return { ok: false, reason: 'invalid' }
  // 55000 refuses legacy v1 versions; missing RPCs mean this lane is unsupported.
  if (code === '55000' || code === 'PGRST202' || code === '42883') {
    return { ok: false, reason: 'unsupported' }
  }
  return UNAVAILABLE
}

function parsePublished(row: unknown): VersionedPublishedAssignment | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const raw = row as Record<string, unknown>
  const id = normalizedUuid(raw.id)
  const templateId = normalizedUuid(raw.template_id)
  if (!id || !templateId) return null
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    return null
  }
  if (!nonblank(raw.title)) return null
  const area = TEMPLATE_AREAS.find((candidate) => candidate === raw.area)
  if (!area) return null
  if (raw.answer_schema !== 2) return null
  if (raw.draft_revision !== undefined && raw.draft_revision !== null) return null
  if (!isInstant(raw.published_at)) return null
  return {
    id,
    templateId,
    version: raw.version,
    title: raw.title,
    area,
    publishedAt: raw.published_at,
    answerSchema: 2,
  }
}

function parseWorker(row: unknown): VersionedAssignmentWorker | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const raw = row as Record<string, unknown>
  const id = normalizedUuid(raw.id)
  if (!id) return null
  const email = raw.email
  if (email !== null && (typeof email !== 'string' || !nonblank(email))) return null
  return { id, email: email === null ? null : email }
}

/** Uses the authenticated SDK instance; PostgreSQL, not this adapter, authorizes calls. */
export function createVersionedAssignmentsClient(client: SupabaseClient): VersionedAssignmentsClient {
  return {
    async listPublished() {
      try {
        const { data, error } = await client.rpc('checklist_assignment_v2_published')
        if (error) return failure(error.code)
        if (!Array.isArray(data)) return UNAVAILABLE
        const published: VersionedPublishedAssignment[] = []
        for (const row of data) {
          const version = parsePublished(row)
          if (!version) return UNAVAILABLE
          published.push(version)
        }
        return { ok: true, data: published }
      } catch {
        return UNAVAILABLE
      }
    },

    async listWorkers() {
      try {
        const { data, error } = await client.rpc('checklist_assignment_workers')
        if (error) return failure(error.code)
        if (!Array.isArray(data)) return UNAVAILABLE
        const available: VersionedAssignmentWorker[] = []
        for (const row of data) {
          const worker = parseWorker(row)
          if (!worker) return UNAVAILABLE
          available.push(worker)
        }
        return { ok: true, data: available }
      } catch {
        return UNAVAILABLE
      }
    },

    async create(input) {
      if (!input || typeof input !== 'object') return INVALID
      if (!isUuid(input.versionId) || !isUuid(input.workerId)
        || !isFiniteCalendarDate(input.dueOn) || !isUuid(input.creationKey)) {
        return INVALID
      }
      try {
        // The RPC returns a scalar uuid; never fall back to the legacy create RPC.
        const { data, error } = await client.rpc('checklist_assignment_v2_create', {
          p_version_id: input.versionId,
          p_worker_id: input.workerId,
          p_due_on: input.dueOn,
          p_creation_key: input.creationKey,
        })
        if (error) return failure(error.code)
        if (!isUuid(data)) return UNAVAILABLE
        return { ok: true, data: { id: data } }
      } catch {
        return UNAVAILABLE
      }
    },
  }
}
