import { describe, expect, it } from 'vitest'
import type { VersionedPublishedAssignment } from '../api/versionedAssignmentsClient'
import {
  latestPublishedVersions,
  visiblePublishedVersions,
} from './versionedAssignmentRules'

const publishedAt = '2026-12-09T10:00:00Z'

function published(
  id: string,
  templateId: string,
  version: number,
  title: string,
  area: VersionedPublishedAssignment['area'] = 'vehicles',
): VersionedPublishedAssignment {
  return {
    id,
    templateId,
    version,
    title,
    area,
    publishedAt,
    answerSchema: 2,
  }
}

describe('published assignment version selection', () => {
  it('keeps the highest numeric version per templateId and preserves the server order of survivors', () => {
    const catalog = [
      published('alpha-v2', 'template-alpha', 2, 'Orden y limpieza'),
      published('beta-v1', 'template-beta', 1, 'Revisión de vehículos'),
      published('alpha-v10', 'template-alpha', 10, 'Orden renombrada', 'premises'),
      published('gamma-v9', 'template-gamma', 9, 'Apertura', 'prevention'),
      published('beta-v3', 'template-beta', 3, 'Revisión renombrada'),
      published('gamma-v2', 'template-gamma', 2, 'Apertura', 'prevention'),
    ]

    expect(latestPublishedVersions(catalog).map((entry) => entry.id)).toEqual([
      'alpha-v10',
      'gamma-v9',
      'beta-v3',
    ])
  })

  it('groups by templateId rather than title, including duplicate titles across templates', () => {
    const catalog = [
      published('a-v1', 'template-a', 1, 'Checklist de apertura', 'premises'),
      published('b-v1', 'template-b', 1, 'Checklist de apertura', 'premises'),
      published('a-v2', 'template-a', 2, 'Checklist renombrada', 'premises'),
      published('b-v2', 'template-b', 2, 'Checklist de apertura', 'premises'),
    ]

    expect(latestPublishedVersions(catalog).map((entry) => entry.id)).toEqual([
      'a-v2',
      'b-v2',
    ])
  })

  it('returns only latest versions by default and every published version when older ones are shown', () => {
    const catalog = [
      published('a-v1', 'template-a', 1, 'Apertura'),
      published('b-v1', 'template-b', 1, 'Cierre'),
      published('a-v2', 'template-a', 2, 'Apertura'),
    ]

    expect(visiblePublishedVersions(catalog, false).map((entry) => entry.id)).toEqual([
      'b-v1',
      'a-v2',
    ])
    const all = visiblePublishedVersions(catalog, true)
    expect(all.map((entry) => entry.id)).toEqual(['a-v1', 'b-v1', 'a-v2'])
    expect(all).not.toBe(catalog)
  })
})
