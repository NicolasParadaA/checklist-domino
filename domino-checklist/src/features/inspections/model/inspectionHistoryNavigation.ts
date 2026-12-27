import { UUID_PATTERN } from '../../../shared/kernel/identifiers'

export const INSPECTION_HISTORY_PATH = '/inspecciones'
const LEGACY_ATTEMPT_HASH_PREFIX = '#inspection-attempt-'

export function isInspectionAttemptId(value: string): boolean {
  return UUID_PATTERN.test(value)
}

export function inspectionAttemptPath(attemptId: string): string {
  return `${INSPECTION_HISTORY_PATH}/${attemptId.toLowerCase()}`
}

export function legacyInspectionAttemptId(hash: string): string | null {
  if (!hash.startsWith(LEGACY_ATTEMPT_HASH_PREFIX)) return null
  const candidate = hash.slice(LEGACY_ATTEMPT_HASH_PREFIX.length)
  return isInspectionAttemptId(candidate) ? candidate.toLowerCase() : null
}
