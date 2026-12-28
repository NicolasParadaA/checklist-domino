import type {
  VersionedInspectionHistoryAttempt,
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
} from '../api/versionedInspectionHistoryClient'

export function isLegacyHistoryAttempt(
  attempt: VersionedInspectionHistoryAttempt,
): attempt is VersionedInspectionHistoryAttemptV1 {
  return attempt.answerSchema === 1
}

export function legacyHistoryAttempts(
  attempts: readonly VersionedInspectionHistoryAttempt[],
): VersionedInspectionHistoryAttemptV1[] {
  return attempts.filter(isLegacyHistoryAttempt)
}

export type HistoryLaneComposition = {
  readonly legacyCount: number
  readonly configurableCount: number
  readonly hasLegacy: boolean
  readonly hasConfigurable: boolean
  readonly mixed: boolean
}

export function historyLaneComposition(
  attempts: readonly VersionedInspectionHistoryAttempt[],
): HistoryLaneComposition {
  let legacyCount = 0
  let configurableCount = 0
  for (const attempt of attempts) {
    if (attempt.answerSchema === 1) legacyCount += 1
    else configurableCount += 1
  }
  return {
    legacyCount,
    configurableCount,
    hasLegacy: legacyCount > 0,
    hasConfigurable: configurableCount > 0,
    mixed: legacyCount > 0 && configurableCount > 0,
  }
}

export type StoredAuditSummary =
  | { readonly kind: 'disabled' }
  | {
      readonly kind: 'stored'
      readonly earnedPoints: number
      readonly maxPoints: number
      readonly percentage: number | null
      readonly verdict: 'passed' | 'failed' | null
    }

/**
 * Maps a stored audit snapshot without recalculating or inferring any value.
 * Null means the audit was disabled; stored null fields remain absent values.
 */
export function storedAuditSummary(
  audit: VersionedInspectionHistoryAttemptV2['auditResult'],
): StoredAuditSummary {
  if (audit === null) return { kind: 'disabled' }
  return {
    kind: 'stored',
    earnedPoints: audit.earned_points,
    maxPoints: audit.max_points,
    percentage: audit.percentage,
    verdict: audit.verdict,
  }
}
