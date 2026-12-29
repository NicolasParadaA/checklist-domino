import type {
  VersionedTemplateLifecycleMetadata,
  VersionedTemplateMetadata,
  VersionedTemplateVersion,
} from '../api/versionedTemplatesClient'

export type VersionedTemplateArchiveTarget = {
  readonly kind: 'archive'
  readonly templateId: string
  readonly title: string
}

export type VersionedTemplateDeleteTarget = {
  readonly kind: 'delete'
  readonly templateId: string
  readonly versionId: string
  readonly version: number
  readonly title: string
  readonly draftRevision: string
}

export type VersionedTemplateLifecycleTarget =
  | VersionedTemplateArchiveTarget
  | VersionedTemplateDeleteTarget

export type VersionedTemplateLifecycleGroup = {
  readonly templateId: string
  readonly title: string
  readonly archivedAt: string | null
  readonly rows: readonly VersionedTemplateLifecycleMetadata[]
}

export type VersionedTemplateArchiveState = 'missing' | 'active' | 'archived' | 'mixed'
export type VersionedTemplateDraftState = 'missing' | 'same-draft' | 'changed'

export function metadataFromVersion(version: VersionedTemplateVersion): VersionedTemplateMetadata {
  return {
    id: version.id,
    templateId: version.templateId,
    version: version.version,
    title: version.title,
    area: version.area,
    publishedAt: version.publishedAt,
    answerSchema: 2,
    draftRevision: version.publishedAt === null ? version.draftRevision : null,
  }
}

export function lifecycleMetadataFromVersion(
  version: VersionedTemplateVersion,
  archivedAt: string | null,
): VersionedTemplateLifecycleMetadata {
  return { ...metadataFromVersion(version), archivedAt }
}

export function upsertTemplateMetadata<T extends VersionedTemplateMetadata>(
  versions: readonly T[],
  entry: T,
): readonly T[] {
  const index = versions.findIndex((candidate) => candidate.id === entry.id)
  if (index === -1) return [entry, ...versions]
  return versions.map((candidate, position) => (position === index ? entry : candidate))
}

export function groupLifecycleMetadata(
  entries: readonly VersionedTemplateLifecycleMetadata[],
): readonly VersionedTemplateLifecycleGroup[] {
  const grouped = new Map<string, VersionedTemplateLifecycleMetadata[]>()
  for (const entry of entries) {
    const rows = grouped.get(entry.templateId)
    if (rows) rows.push(entry)
    else grouped.set(entry.templateId, [entry])
  }
  return [...grouped.entries()].map(([templateId, rows]) => {
    const first = rows[0]
    if (!first) return { templateId, title: '', archivedAt: null, rows }
    const archivedAt = rows.find((row) => row.archivedAt !== null)?.archivedAt ?? null
    return { templateId, title: first.title, archivedAt, rows }
  })
}

export function visibleLifecycleGroups(
  groups: readonly VersionedTemplateLifecycleGroup[],
  showArchived: boolean,
): readonly VersionedTemplateLifecycleGroup[] {
  return showArchived ? groups : groups.filter((group) => group.archivedAt === null)
}

export function archiveTargetForTemplate(
  entries: readonly VersionedTemplateLifecycleMetadata[],
  templateId: string,
): VersionedTemplateArchiveTarget | null {
  const rows = entries.filter((entry) => entry.templateId === templateId)
  const first = rows[0]
  if (!first) return null
  if (rows.some((row) => row.archivedAt !== null)) return null
  if (!rows.some((row) => row.publishedAt !== null)) return null
  return { kind: 'archive', templateId, title: first.title }
}

export function deleteTargetForMetadata(
  entry: VersionedTemplateLifecycleMetadata,
): VersionedTemplateDeleteTarget | null {
  if (!isDraftV2Metadata(entry) || entry.draftRevision === null) return null
  return {
    kind: 'delete',
    templateId: entry.templateId,
    versionId: entry.id,
    version: entry.version,
    title: entry.title,
    draftRevision: entry.draftRevision,
  }
}

export function templateArchiveState(
  entries: readonly VersionedTemplateLifecycleMetadata[],
  templateId: string,
): VersionedTemplateArchiveState {
  const rows = entries.filter((entry) => entry.templateId === templateId)
  if (rows.length === 0) return 'missing'
  const archived = rows.filter((row) => row.archivedAt !== null).length
  if (archived === 0) return 'active'
  if (archived === rows.length) return 'archived'
  return 'mixed'
}

export function draftResolutionState(
  entries: readonly VersionedTemplateLifecycleMetadata[],
  templateId: string,
  versionId: string,
  expectedDraftRevision: string,
): VersionedTemplateDraftState {
  const row = entries.find((entry) => entry.id === versionId && entry.templateId === templateId)
  if (!row) return 'missing'
  if (isDraftV2Metadata(row) && row.draftRevision === expectedDraftRevision) return 'same-draft'
  return 'changed'
}

export function sameVersionIdentity(
  entry: VersionedTemplateMetadata,
  version: VersionedTemplateVersion,
): boolean {
  return entry.id === version.id
    && entry.templateId === version.templateId
    && entry.version === version.version
    && entry.title === version.title
    && entry.area === version.area
}

export function isPublishedV2Metadata(entry: VersionedTemplateMetadata): boolean {
  return entry.answerSchema === 2 && entry.publishedAt !== null && entry.draftRevision === null
}

export function isDraftV2Metadata(entry: VersionedTemplateMetadata): boolean {
  return entry.answerSchema === 2 && entry.publishedAt === null && entry.draftRevision !== null
}
