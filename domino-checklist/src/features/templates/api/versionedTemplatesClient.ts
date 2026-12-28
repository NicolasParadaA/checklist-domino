import type { SupabaseClient } from '@supabase/supabase-js'
import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import { nonblank } from '../../../shared/kernel/nonblank'
import { TEMPLATE_AREAS, type TemplateArea } from '../../../shared/kernel/workAreas'
import {
  parseVersionedAnswerDefinition,
  type VersionedAnswerDefinition,
} from '../model/versionedAnswerModel'

export type VersionedTemplateVersion = {
  readonly id: string
  readonly templateId: string
  readonly version: number
  readonly title: string
  readonly area: TemplateArea
  readonly items: readonly string[]
  readonly publishedAt: string | null
  readonly draftRevision: string | null
  readonly definition: VersionedAnswerDefinition
}

export type VersionedTemplatesFailureReason =
  | 'unauthorized'
  | 'stale'
  | 'invalid'
  | 'unsupported'
  | 'unconfirmed'

export type VersionedTemplatesResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: VersionedTemplatesFailureReason }

export type CreateVersionedTemplateDraftInput = {
  readonly templateId: null
  readonly creationKey: string
  readonly title: string
  readonly area: TemplateArea
  readonly definition: VersionedAnswerDefinition
}

export type UpdateVersionedTemplateDraftInput = {
  readonly templateId: string
  readonly expectedVersionId: string
  readonly expectedDraftRevision: string | null
  readonly title: string
  readonly area: TemplateArea
  readonly definition: VersionedAnswerDefinition
}

export type SaveVersionedTemplateDraftInput =
  | CreateVersionedTemplateDraftInput
  | UpdateVersionedTemplateDraftInput

export type VersionedTemplatesClient = {
  read(versionId: string): Promise<VersionedTemplatesResult<VersionedTemplateVersion | null>>
  saveDraft(input: SaveVersionedTemplateDraftInput): Promise<VersionedTemplatesResult<VersionedTemplateVersion>>
}

const UNCONFIRMED = { ok: false, reason: 'unconfirmed' } as const
const INVALID = { ok: false, reason: 'invalid' } as const
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

function normalizedUuid(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null
}

function isInstant(value: unknown): value is string {
  return typeof value === 'string' && INSTANT_PATTERN.test(value) && Number.isFinite(Date.parse(value))
}

function failure(code: string): VersionedTemplatesResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  if (code === '40001' || code === 'P0002') return { ok: false, reason: 'stale' }
  if (code === '22023' || code === '55000') return { ok: false, reason: 'invalid' }
  if (code === 'PGRST202') return { ok: false, reason: 'unsupported' }
  return UNCONFIRMED
}

function parseVersionedVersion(row: unknown): VersionedTemplateVersion | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const raw = row as Record<string, unknown>
  const id = normalizedUuid(raw.id)
  const templateId = normalizedUuid(raw.template_id)
  if (!id || !templateId) return null
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return null
  const title = raw.title
  if (!nonblank(title)) return null
  const area = TEMPLATE_AREAS.find((candidate) => candidate === raw.area)
  if (!area) return null
  if (raw.answer_schema !== 2) return null
  const definition = parseVersionedAnswerDefinition(raw.answer_model)
  if (!definition) return null
  if (!Array.isArray(raw.items) || raw.items.length !== definition.questions.length) return null
  const items: string[] = []
  for (const [index, question] of definition.questions.entries()) {
    if (raw.items[index] !== question.prompt) return null
    items.push(question.prompt)
  }
  let publishedAt: string | null
  if (raw.published_at === null) publishedAt = null
  else if (isInstant(raw.published_at)) publishedAt = raw.published_at
  else return null
  let draftRevision: string | null
  if (publishedAt === null) {
    draftRevision = normalizedUuid(raw.draft_revision)
    if (!draftRevision) return null
  } else {
    if (raw.draft_revision !== null) return null
    draftRevision = null
  }
  return { id, templateId, version: raw.version, title, area, items, publishedAt, draftRevision, definition }
}

type PreparedSave = {
  readonly templateId: string | null
  readonly expectedVersionId: string | null
  readonly expectedDraftRevision: string | null
  readonly args: {
    p_template_id: string | null
    p_expected_version_id: string | null
    p_title: string
    p_area: TemplateArea
    p_definition: VersionedAnswerDefinition
    p_expected_draft_revision: string | null
    p_creation_key: string | null
  }
}

function prepareSave(input: SaveVersionedTemplateDraftInput): PreparedSave | null {
  if (!nonblank(input.title)) return null
  if (!TEMPLATE_AREAS.some((candidate) => candidate === input.area)) return null
  if (!parseVersionedAnswerDefinition(input.definition)) return null
  if (input.templateId === null) {
    if (!isUuid(input.creationKey)) return null
    return {
      templateId: null,
      expectedVersionId: null,
      expectedDraftRevision: null,
      args: {
        p_template_id: null,
        p_expected_version_id: null,
        p_title: input.title,
        p_area: input.area,
        p_definition: input.definition,
        p_expected_draft_revision: null,
        p_creation_key: input.creationKey,
      },
    }
  }
  if (!isUuid(input.templateId) || !isUuid(input.expectedVersionId)) return null
  const revision = input.expectedDraftRevision
  if (revision !== null && !isUuid(revision)) return null
  return {
    templateId: input.templateId,
    expectedVersionId: input.expectedVersionId,
    expectedDraftRevision: revision,
    args: {
      p_template_id: input.templateId,
      p_expected_version_id: input.expectedVersionId,
      p_title: input.title,
      p_area: input.area,
      p_definition: input.definition,
      p_expected_draft_revision: revision,
      p_creation_key: null,
    },
  }
}

/** Uses the authenticated SDK instance; PostgreSQL, not this adapter, authorizes writes. */
export function createVersionedTemplatesClient(client: SupabaseClient): VersionedTemplatesClient {
  return {
    async read(versionId) {
      if (!isUuid(versionId)) return INVALID
      try {
        const { data, error } = await client.rpc('checklist_template_v2_read', { p_version_id: versionId })
        if (error) return failure(error.code)
        if (data === null) return { ok: true, data: null }
        const version = parseVersionedVersion(data)
        if (!version || version.id !== versionId.toLowerCase()) return UNCONFIRMED
        return { ok: true, data: version }
      } catch {
        return UNCONFIRMED
      }
    },

    async saveDraft(input) {
      const prepared = prepareSave(input)
      if (!prepared) return INVALID
      try {
        const { data, error } = await client.rpc('checklist_template_v2_save_draft', prepared.args)
        if (error) return failure(error.code)
        const saved = parseVersionedVersion(data)
        if (!saved || saved.publishedAt !== null || saved.draftRevision === null) return UNCONFIRMED
        if (prepared.templateId !== null) {
          if (saved.templateId !== prepared.templateId.toLowerCase()) return UNCONFIRMED
          if (prepared.expectedDraftRevision !== null
            && (saved.id !== prepared.expectedVersionId?.toLowerCase()
              || saved.draftRevision === prepared.expectedDraftRevision.toLowerCase())) return UNCONFIRMED
        }
        return { ok: true, data: saved }
      } catch {
        return UNCONFIRMED
      }
    },
  }
}
