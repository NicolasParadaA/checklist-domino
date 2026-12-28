import { UUID_PATTERN } from '../../../shared/kernel/identifiers'
import type { VersionedPublishedAssignment } from '../api/versionedAssignmentsClient'

const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

export type VersionedAssignmentFieldErrors = {
  readonly version: boolean
  readonly worker: boolean
  readonly date: boolean
}

export type VersionedAssignmentChoice = {
  readonly versionId: string
  readonly workerId: string
  readonly dueOn: string
  readonly versionIds: readonly string[]
  readonly workerIds: readonly string[]
}

export function isUuidValue(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

/** Accept only real proleptic-Gregorian calendar days in `YYYY-MM-DD` form. */
export function isFiniteCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = CALENDAR_DAY.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12) return false
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  return day >= 1 && day <= monthDays
}

export function validateVersionedAssignmentChoice(
  choice: VersionedAssignmentChoice,
): VersionedAssignmentFieldErrors {
  return {
    version: !choice.versionIds.includes(choice.versionId),
    worker: !choice.workerIds.includes(choice.workerId),
    date: !isFiniteCalendarDate(choice.dueOn),
  }
}

export type PublishedVersionClassification<T extends VersionedPublishedAssignment> = {
  readonly latestByTemplate: ReadonlyMap<string, T>
  readonly latest: readonly T[]
  readonly older: readonly T[]
}

/**
 * Latest published version per templateId, chosen by highest numeric version
 * (never by title), preserving the server's relative order among survivors.
 * The first entry wins an equal-version tie so every entry has one
 * identity-based latest/older classification.
 */
export function classifyPublishedVersions<T extends VersionedPublishedAssignment>(
  versions: readonly T[],
): PublishedVersionClassification<T> {
  const latestByTemplate = new Map<string, T>()
  for (const candidate of versions) {
    const current = latestByTemplate.get(candidate.templateId)
    if (!current || candidate.version > current.version) {
      latestByTemplate.set(candidate.templateId, candidate)
    }
  }
  const latest: T[] = []
  const older: T[] = []
  for (const candidate of versions) {
    if (latestByTemplate.get(candidate.templateId) === candidate) {
      latest.push(candidate)
    } else {
      older.push(candidate)
    }
  }
  return { latestByTemplate, latest, older }
}

export function isLatestPublishedVersion<T extends VersionedPublishedAssignment>(
  version: T,
  latestByTemplate: ReadonlyMap<string, T>,
): boolean {
  return latestByTemplate.get(version.templateId) === version
}

export function latestPublishedVersions<T extends VersionedPublishedAssignment>(
  versions: readonly T[],
): T[] {
  return [...classifyPublishedVersions(versions).latest]
}

/**
 * Assignment catalog: latest published versions only by default, or every
 * published version when older versions are explicitly revealed.
 */
export function visiblePublishedVersions<T extends VersionedPublishedAssignment>(
  versions: readonly T[],
  showOlder: boolean,
): T[] {
  return showOlder ? [...versions] : latestPublishedVersions(versions)
}

export type VersionSelectionReconciliation = {
  readonly versionId: string
  readonly rotateCreationKey: boolean
}

/**
 * Single policy for keeping or clearing a selected published version after the
 * catalog or older-version visibility changes. Clearing a non-empty selection
 * rotates the creation key so the next intent cannot reuse the previous one.
 */
export function reconcileVersionSelection<T extends VersionedPublishedAssignment>(
  versions: readonly T[],
  showOlder: boolean,
  versionId: string,
): VersionSelectionReconciliation {
  if (versionId === '') {
    return { versionId: '', rotateCreationKey: false }
  }
  const visible = visiblePublishedVersions(versions, showOlder)
  return visible.some((entry) => entry.id === versionId)
    ? { versionId, rotateCreationKey: false }
    : { versionId: '', rotateCreationKey: true }
}
