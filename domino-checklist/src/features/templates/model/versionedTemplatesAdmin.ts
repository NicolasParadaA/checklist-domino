import type {
  VersionedTemplateMetadata,
  VersionedTemplateVersion,
} from '../api/versionedTemplatesClient'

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

export function upsertTemplateMetadata(
  versions: readonly VersionedTemplateMetadata[],
  entry: VersionedTemplateMetadata,
): readonly VersionedTemplateMetadata[] {
  const index = versions.findIndex((candidate) => candidate.id === entry.id)
  if (index === -1) return [entry, ...versions]
  return versions.map((candidate, position) => (position === index ? entry : candidate))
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
