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

export type VersionedTemplateMetadata = {
  readonly id: string
  readonly templateId: string
  readonly version: number
  readonly title: string
  readonly area: TemplateArea
  readonly publishedAt: string | null
  readonly answerSchema: 1 | 2
  readonly draftRevision: string | null
}

export type VersionedTemplateLifecycleMetadata = VersionedTemplateMetadata & {
  readonly archivedAt: string | null
}

export type VersionedTemplateArchiveResult = {
  readonly templateId: string
  readonly archivedAt: string
}

export type VersionedTemplateDeleteDraftResult = {
  readonly templateId: string
  readonly versionId: string
  readonly templateRemoved: boolean
}

export type VersionedTemplatesFailureReason =
  | 'unauthorized'
  | 'stale'
  | 'missing'
  | 'invalid'
  | 'unsupported'
  | 'referenced'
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
  list(): Promise<VersionedTemplatesResult<readonly VersionedTemplateMetadata[]>>
  listLifecycle(): Promise<VersionedTemplatesResult<readonly VersionedTemplateLifecycleMetadata[]>>
  saveDraft(input: SaveVersionedTemplateDraftInput): Promise<VersionedTemplatesResult<VersionedTemplateVersion>>
  publish(
    templateId: string,
    versionId: string,
    expectedDraftRevision: string,
  ): Promise<VersionedTemplatesResult<VersionedTemplateVersion>>
  archive(templateId: string): Promise<VersionedTemplatesResult<VersionedTemplateArchiveResult>>
  deleteDraft(
    templateId: string,
    versionId: string,
    expectedDraftRevision: string,
  ): Promise<VersionedTemplatesResult<VersionedTemplateDeleteDraftResult>>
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

function adminFailure(code: string): VersionedTemplatesResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  if (code === '40001') return { ok: false, reason: 'stale' }
  if (code === 'P0002') return { ok: false, reason: 'missing' }
  if (code === '22023') return { ok: false, reason: 'invalid' }
  if (code === '55000' || code === 'PGRST202') return { ok: false, reason: 'unsupported' }
  return UNCONFIRMED
}

function lifecycleFailure(code: string): VersionedTemplatesResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  if (code === '40001' || code === 'P0002') return { ok: false, reason: 'stale' }
  if (code === '23503') return { ok: false, reason: 'referenced' }
  if (code === '22023') return { ok: false, reason: 'invalid' }
  if (code === '55000' || code === 'PGRST202') return { ok: false, reason: 'unsupported' }
  return UNCONFIRMED
}

const METADATA_KEYS = [
  'id', 'template_id', 'version', 'title', 'area', 'published_at', 'answer_schema', 'draft_revision',
] as const
const LIFECYCLE_METADATA_KEYS = [...METADATA_KEYS, 'archived_at'] as const

function parseMetadataFields(raw: Record<string, unknown>): VersionedTemplateMetadata | null {
  const id = normalizedUuid(raw.id)
  const templateId = normalizedUuid(raw.template_id)
  if (!id || !templateId) return null
  const version = raw.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > 2147483647) {
    return null
  }
  const title = raw.title
  if (!nonblank(title)) return null
  const area = TEMPLATE_AREAS.find((candidate) => candidate === raw.area)
  if (!area) return null
  const publishedAt = raw.published_at
  if (publishedAt !== null && !isInstant(publishedAt)) return null
  const answerSchema = raw.answer_schema
  if (answerSchema !== 1 && answerSchema !== 2) return null
  const rawRevision = raw.draft_revision
  let draftRevision: string | null
  if (answerSchema === 1) {
    if (rawRevision !== null) return null
    draftRevision = null
  } else if (publishedAt === null) {
    draftRevision = normalizedUuid(rawRevision)
    if (!draftRevision) return null
  } else {
    if (rawRevision !== null) return null
    draftRevision = null
  }
  return {
    id,
    templateId,
    version,
    title,
    area,
    publishedAt,
    answerSchema,
    draftRevision,
  }
}

function parseTemplateMetadata(row: unknown): VersionedTemplateMetadata | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const raw = row as Record<string, unknown>
  if (Object.keys(raw).length !== METADATA_KEYS.length
    || !METADATA_KEYS.every((key) => Object.hasOwn(raw, key))) return null
  return parseMetadataFields(raw)
}

function parseLifecycleMetadata(row: unknown): VersionedTemplateLifecycleMetadata | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const raw = row as Record<string, unknown>
  if (Object.keys(raw).length !== LIFECYCLE_METADATA_KEYS.length
    || !LIFECYCLE_METADATA_KEYS.every((key) => Object.hasOwn(raw, key))) return null
  const metadata = parseMetadataFields(raw)
  if (!metadata) return null
  let archivedAt: string | null
  if (raw.archived_at === null) archivedAt = null
  else if (isInstant(raw.archived_at)) archivedAt = raw.archived_at
  else return null
  return { ...metadata, archivedAt }
}

function parseTemplateMetadataList<T extends VersionedTemplateMetadata>(
  data: unknown,
  parseRow: (row: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(data)) return null
  const parsed: T[] = []
  const seenIds = new Set<string>()
  const seenVersions = new Set<string>()
  for (const row of data) {
    const item = parseRow(row)
    if (!item) return null
    const versionKey = `${item.templateId}|${item.version}`
    if (seenIds.has(item.id) || seenVersions.has(versionKey)) return null
    seenIds.add(item.id)
    seenVersions.add(versionKey)
    parsed.push(item)
  }
  return parsed
}

function parseArchiveResult(
  data: unknown,
  expectedTemplateId: string,
): VersionedTemplateArchiveResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const raw = data as Record<string, unknown>
  if (Object.keys(raw).length !== 2
    || !Object.hasOwn(raw, 'template_id')
    || !Object.hasOwn(raw, 'archived_at')) return null
  const templateId = normalizedUuid(raw.template_id)
  if (!templateId || templateId !== expectedTemplateId) return null
  const archivedAt = raw.archived_at
  if (!isInstant(archivedAt)) return null
  return { templateId, archivedAt }
}

function parseDeleteDraftResult(
  data: unknown,
  expectedTemplateId: string,
  expectedVersionId: string,
): VersionedTemplateDeleteDraftResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const raw = data as Record<string, unknown>
  if (Object.keys(raw).length !== 3
    || !Object.hasOwn(raw, 'template_id')
    || !Object.hasOwn(raw, 'version_id')
    || !Object.hasOwn(raw, 'template_removed')) return null
  const templateId = normalizedUuid(raw.template_id)
  const versionId = normalizedUuid(raw.version_id)
  if (!templateId || templateId !== expectedTemplateId
    || !versionId || versionId !== expectedVersionId) return null
  if (typeof raw.template_removed !== 'boolean') return null
  return { templateId, versionId, templateRemoved: raw.template_removed }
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
  let activePublish: {
    readonly key: string
    readonly promise: Promise<VersionedTemplatesResult<VersionedTemplateVersion>>
  } | null = null
  let activeLifecycle: {
    readonly key: string
    readonly promise: Promise<VersionedTemplatesResult<unknown>>
  } | null = null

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

    async list() {
      try {
        const { data, error } = await client.rpc('checklist_template_v2_list')
        if (error) return adminFailure(error.code)
        const listed = parseTemplateMetadataList(data, parseTemplateMetadata)
        if (!listed) return UNCONFIRMED
        return { ok: true, data: listed }
      } catch {
        return UNCONFIRMED
      }
    },

    async listLifecycle() {
      try {
        const { data, error } = await client.rpc('checklist_template_v2_lifecycle_list')
        if (error) return adminFailure(error.code)
        const listed = parseTemplateMetadataList(data, parseLifecycleMetadata)
        if (!listed) return UNCONFIRMED
        return { ok: true, data: listed }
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

    async publish(templateId, versionId, expectedDraftRevision) {
      if (!isUuid(templateId) || !isUuid(versionId) || !isUuid(expectedDraftRevision)) return INVALID
      const key = `${templateId.toLowerCase()}|${versionId.toLowerCase()}|${expectedDraftRevision.toLowerCase()}`
      if (activePublish !== null) {
        if (activePublish.key === key) return activePublish.promise
        return UNCONFIRMED
      }
      const promise = (async (): Promise<VersionedTemplatesResult<VersionedTemplateVersion>> => {
        try {
          const { data, error } = await client.rpc('checklist_template_v2_publish', {
            p_template_id: templateId,
            p_version_id: versionId,
            p_expected_draft_revision: expectedDraftRevision,
          })
          if (error) return adminFailure(error.code)
          const published = parseVersionedVersion(data)
          if (!published || published.publishedAt === null || published.draftRevision !== null) {
            return UNCONFIRMED
          }
          if (published.id !== versionId.toLowerCase()
            || published.templateId !== templateId.toLowerCase()) return UNCONFIRMED
          return { ok: true, data: published }
        } catch {
          return UNCONFIRMED
        }
      })()
      activePublish = { key, promise }
      try {
        return await promise
      } finally {
        if (activePublish?.promise === promise) activePublish = null
      }
    },

    async archive(templateId) {
      if (!isUuid(templateId)) return INVALID
      const key = `archive|${templateId.toLowerCase()}`
      if (activeLifecycle !== null) {
        if (activeLifecycle.key === key) {
          return activeLifecycle.promise as Promise<VersionedTemplatesResult<VersionedTemplateArchiveResult>>
        }
        return UNCONFIRMED
      }
      const promise = (async (): Promise<VersionedTemplatesResult<VersionedTemplateArchiveResult>> => {
        try {
          const { data, error } = await client.rpc('checklist_template_archive', {
            p_template_id: templateId,
          })
          if (error) return lifecycleFailure(error.code)
          const archived = parseArchiveResult(data, templateId.toLowerCase())
          if (!archived) return UNCONFIRMED
          return { ok: true, data: archived }
        } catch {
          return UNCONFIRMED
        }
      })()
      activeLifecycle = { key, promise }
      try {
        return await promise
      } finally {
        if (activeLifecycle?.promise === promise) activeLifecycle = null
      }
    },

    async deleteDraft(templateId, versionId, expectedDraftRevision) {
      if (!isUuid(templateId) || !isUuid(versionId) || !isUuid(expectedDraftRevision)) return INVALID
      const key = `delete|${templateId.toLowerCase()}|${versionId.toLowerCase()}|${expectedDraftRevision.toLowerCase()}`
      if (activeLifecycle !== null) {
        if (activeLifecycle.key === key) {
          return activeLifecycle.promise as Promise<VersionedTemplatesResult<VersionedTemplateDeleteDraftResult>>
        }
        return UNCONFIRMED
      }
      const promise = (async (): Promise<VersionedTemplatesResult<VersionedTemplateDeleteDraftResult>> => {
        try {
          const { data, error } = await client.rpc('checklist_template_v2_delete_draft', {
            p_template_id: templateId,
            p_version_id: versionId,
            p_expected_draft_revision: expectedDraftRevision,
          })
          if (error) return lifecycleFailure(error.code)
          const removed = parseDeleteDraftResult(data, templateId.toLowerCase(), versionId.toLowerCase())
          if (!removed) return UNCONFIRMED
          return { ok: true, data: removed }
        } catch {
          return UNCONFIRMED
        }
      })()
      activeLifecycle = { key, promise }
      try {
        return await promise
      } finally {
        if (activeLifecycle?.promise === promise) activeLifecycle = null
      }
    },
  }
}
