import type { SupabaseClient } from '@supabase/supabase-js'
import { TEMPLATE_AREAS, type TemplateArea } from '../templates/templatesClient'

/** A published version an administrator may assign. */
export type PublishedAssignmentVersion = {
  readonly id: string
  readonly title: string
  readonly area: TemplateArea
  readonly version: number
}

/** Product labels for the assignment areas (requisitos-v1.md, §2). */
export const AREA_LABELS: Record<TemplateArea, string> = {
  premises: 'Instalaciones', vehicles: 'Vehículos', prevention: 'Prevención',
}

/** One assignment as its own worker sees it in the inbox. */
export type WorkerAssignment = {
  readonly id: string
  readonly title: string
  readonly area: TemplateArea
  readonly version: number
  /** Calendar date `YYYY-MM-DD`; never converted to an instant. */
  readonly dueOn: string
}

export type AssignmentWorker = {
  readonly id: string
  /** The workers RPC may expose no email; the inbox identifies workers by id. */
  readonly email: string | null
}

export type CreateAssignmentInput = {
  readonly versionId: string
  readonly workerId: string
  /** Calendar date `YYYY-MM-DD`; never converted to an instant. */
  readonly dueOn: string
}

export type CreatedAssignment = { readonly id: string }

type FailureReason = 'unauthorized' | 'stale' | 'invalid' | 'unconfirmed'
export type AssignmentsResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: FailureReason }

export type AssignmentsClient = {
  listPublished(): Promise<AssignmentsResult<readonly PublishedAssignmentVersion[]>>
  listWorkers(): Promise<AssignmentsResult<readonly AssignmentWorker[]>>
  listMine(): Promise<AssignmentsResult<readonly WorkerAssignment[]>>
  create(input: CreateAssignmentInput): Promise<AssignmentsResult<CreatedAssignment>>
}

const UNCONFIRMED = { ok: false, reason: 'unconfirmed' } as const
const PUBLISHED_COLUMNS = 'id,title,area,version'
const MINE_COLUMNS = 'id,title,area,version,due_on'
const CALENDAR_DATE = /^(\d{4,7})-(\d{2})-(\d{2})( BC)?$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function parsePublishedVersion(row: unknown): PublishedAssignmentVersion | null {
  if (!row || typeof row !== 'object') return null
  const { id, title, area, version } = row as Record<string, unknown>
  if (!nonblank(id) || !nonblank(title)) return null
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (!TEMPLATE_AREAS.some((candidate) => candidate === area)) return null
  return { id, title, area: area as TemplateArea, version }
}

/** Accept finite PostgreSQL ISO calendar dates, including unpadded long years and BC. */
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = CALENDAR_DATE.exec(value)
  if (!match) return false
  const [, yearText, monthText, dayText, era] = match
  const displayYear = Number(yearText)
  if (displayYear < 1 || (yearText.length > 4 && yearText.startsWith('0'))) return false
  const year = era ? 1 - displayYear : displayYear
  const month = Number(monthText)
  const day = Number(dayText)
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return monthDays !== undefined && day >= 1 && day <= monthDays
}

function parseWorker(row: unknown): AssignmentWorker | null {
  if (!row || typeof row !== 'object') return null
  const { id, email } = row as Record<string, unknown>
  if (!nonblank(id)) return null
  if (email !== null && email !== undefined && !nonblank(email)) return null
  return { id, email: nonblank(email) ? email : null }
}

export function parseWorkerAssignment(row: unknown): WorkerAssignment | null {
  if (!row || typeof row !== 'object') return null
  const { id, title, area, version, due_on: dueOn } = row as Record<string, unknown>
  if (!nonblank(id) || !nonblank(title)) return null
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (!TEMPLATE_AREAS.some((candidate) => candidate === area)) return null
  if (!isCalendarDate(dueOn)) return null
  return { id, title, area: area as TemplateArea, version, dueOn }
}

function failure(code: string): AssignmentsResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  // The pinned version is no longer published, or the worker is gone.
  if (code === '40001' || code === 'P0002') return { ok: false, reason: 'stale' }
  if (code === '22023') return { ok: false, reason: 'invalid' }
  return UNCONFIRMED
}

/** Shared authenticated SDK instance; PostgreSQL, not this adapter, authorizes every call. */
export function createAssignmentsClient(client: SupabaseClient): AssignmentsClient {
  return {
    async listPublished() {
      try {
        const { data, error } = await client
          .from('checklist_template_versions')
          .select(PUBLISHED_COLUMNS)
          .not('published_at', 'is', null)
          .order('title', { ascending: true })
          .order('version', { ascending: true })
        if (error) return failure(error.code)
        if (!Array.isArray(data)) return UNCONFIRMED
        const published: PublishedAssignmentVersion[] = []
        for (const row of data) {
          const version = parsePublishedVersion(row)
          if (!version) return UNCONFIRMED
          published.push(version)
        }
        return { ok: true, data: published }
      } catch {
        return UNCONFIRMED
      }
    },

    async listWorkers() {
      try {
        const { data, error } = await client.rpc('checklist_assignment_workers')
        if (error) return failure(error.code)
        if (!Array.isArray(data)) return UNCONFIRMED
        const workers: AssignmentWorker[] = []
        for (const row of data) {
          const worker = parseWorker(row)
          if (!worker) return UNCONFIRMED
          workers.push(worker)
        }
        return { ok: true, data: workers }
      } catch {
        return UNCONFIRMED
      }
    },

    async listMine() {
      try {
        // Row level security returns only the signed-in worker's rows, so the
        // browser sends no worker id and no filter of its own.
        const { data, error } = await client
          .from('checklist_assignments')
          .select(MINE_COLUMNS)
          .order('due_on', { ascending: true })
          .order('id', { ascending: true })
        if (error) return failure(error.code)
        if (!Array.isArray(data)) return UNCONFIRMED
        const assignments: WorkerAssignment[] = []
        for (const row of data) {
          const assignment = parseWorkerAssignment(row)
          if (!assignment) return UNCONFIRMED
          assignments.push(assignment)
        }
        return { ok: true, data: assignments }
      } catch {
        return UNCONFIRMED
      }
    },

    async create(input) {
      try {
        // The RPC returns a scalar uuid; do not request a single object row.
        const { data, error } = await client.rpc('checklist_assignment_create', {
          p_version_id: input.versionId,
          p_worker_id: input.workerId,
          p_due_on: input.dueOn,
        })
        if (error) return failure(error.code)
        if (typeof data !== 'string' || !UUID_PATTERN.test(data)) return UNCONFIRMED
        return { ok: true, data: { id: data } }
      } catch {
        // The server may have committed the assignment before the response was lost.
        return UNCONFIRMED
      }
    },
  }
}
