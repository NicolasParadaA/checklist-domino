import type { SupabaseClient } from '@supabase/supabase-js'

export const TEMPLATE_AREAS = ['premises', 'vehicles', 'prevention'] as const
export type TemplateArea = (typeof TEMPLATE_AREAS)[number]

export type TemplateVersion = {
  readonly id: string
  readonly templateId: string
  readonly version: number
  readonly title: string
  readonly area: TemplateArea
  readonly items: readonly string[]
  readonly publishedAt: string | null
}

export type SaveTemplateDraftInput = {
  readonly templateId: string | null
  readonly expectedVersionId: string | null
  readonly title: string
  readonly area: TemplateArea
  readonly items: readonly string[]
}

type FailureReason = 'unauthorized' | 'stale' | 'invalid' | 'unconfirmed'
export type TemplatesResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly reason: FailureReason }

export type TemplatesClient = {
  list(): Promise<TemplatesResult<readonly TemplateVersion[]>>
  saveDraft(input: SaveTemplateDraftInput): Promise<TemplatesResult<TemplateVersion>>
  publish(templateId: string, versionId: string): Promise<TemplatesResult<TemplateVersion>>
}

const UNCONFIRMED = { ok: false, reason: 'unconfirmed' } as const
const VERSION_COLUMNS = 'id, template_id, version, title, area, items, published_at'

function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function parseVersion(row: unknown): TemplateVersion | null {
  if (!row || typeof row !== 'object') return null
  const { id, template_id: templateId, version, title, area, items, published_at: publishedAt } =
    row as Record<string, unknown>
  if (!nonblank(id) || !nonblank(templateId) || !nonblank(title)) return null
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (!TEMPLATE_AREAS.some((candidate) => candidate === area)) return null
  if (!Array.isArray(items) || !items.every(nonblank)) return null
  if (publishedAt !== null && !nonblank(publishedAt)) return null
  return { id, templateId, version, title, area: area as TemplateArea, items, publishedAt: publishedAt as string | null }
}

function failure(code: string): TemplatesResult<never> {
  if (code === '42501') return { ok: false, reason: 'unauthorized' }
  if (code === '40001' || code === 'P0002') return { ok: false, reason: 'stale' }
  if (code === '22023') return { ok: false, reason: 'invalid' }
  return UNCONFIRMED
}

/** Uses the authenticated SDK instance; PostgreSQL, not this adapter, authorizes writes. */
export function createTemplatesClient(client: SupabaseClient): TemplatesClient {
  return {
    async list() {
      try {
        const { data, error } = await client.from('checklist_template_versions')
          .select(VERSION_COLUMNS).order('version', { ascending: false })
        if (error) return failure(error.code)
        if (!Array.isArray(data)) return UNCONFIRMED
        const latest = new Map<string, TemplateVersion>()
        for (const row of data) {
          const version = parseVersion(row)
          if (!version) return UNCONFIRMED
          if (!latest.has(version.templateId)) latest.set(version.templateId, version)
        }
        return { ok: true, data: [...latest.values()] }
      } catch {
        return UNCONFIRMED
      }
    },

    async saveDraft(input) {
      try {
        const { data, error } = await client.rpc('checklist_template_save_draft', {
          p_template_id: input.templateId,
          p_expected_version_id: input.expectedVersionId,
          p_title: input.title,
          p_area: input.area,
          p_items: input.items,
        }).single()
        if (error) return failure(error.code)
        const version = parseVersion(data)
        if (!version || version.publishedAt !== null) return UNCONFIRMED
        if (input.templateId !== null && input.templateId !== version.templateId) return UNCONFIRMED
        return { ok: true, data: version }
      } catch {
        // The server may have committed the write before the response was lost.
        return UNCONFIRMED
      }
    },

    async publish(templateId, versionId) {
      try {
        const { data, error } = await client.rpc('checklist_template_publish', {
          p_template_id: templateId,
          p_version_id: versionId,
        }).single()
        if (error) return failure(error.code)
        const version = parseVersion(data)
        if (!version?.publishedAt || version.id !== versionId || version.templateId !== templateId) return UNCONFIRMED
        return { ok: true, data: version }
      } catch {
        return UNCONFIRMED
      }
    },
  }
}
