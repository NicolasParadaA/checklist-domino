import type {
  VersionedInspectionHistoryAttempt,
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
} from '../api/versionedInspectionHistoryClient'
import { formatSantiagoDayKey, formatSantiagoDayLabel } from './historyCalendar'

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

export type ConfigurableHistoryMetrics = {
  readonly attempts: number
  readonly passed: number
  readonly failed: number
  readonly withoutVerdict: number
}

function configurableVerdict(
  attempt: VersionedInspectionHistoryAttemptV2,
): 'passed' | 'failed' | 'withoutVerdict' {
  const audit = storedAuditSummary(attempt.auditResult)
  if (audit.kind === 'disabled' || audit.verdict === null) return 'withoutVerdict'
  return audit.verdict
}

export function configurableHistoryMetrics(
  attempts: readonly VersionedInspectionHistoryAttempt[],
): ConfigurableHistoryMetrics {
  let total = 0
  let passed = 0
  let failed = 0
  let withoutVerdict = 0
  for (const attempt of attempts) {
    if (attempt.answerSchema !== 2) continue
    total += 1
    const verdict = configurableVerdict(attempt)
    if (verdict === 'passed') passed += 1
    else if (verdict === 'failed') failed += 1
    else withoutVerdict += 1
  }
  return { attempts: total, passed, failed, withoutVerdict }
}

export type VersionedHistoryActivityDay = {
  readonly key: string
  readonly label: string
  readonly legacy: number
  readonly passed: number
  readonly failed: number
  readonly withoutVerdict: number
}

type ActivityCounts = {
  label: string
  legacy: number
  passed: number
  failed: number
  withoutVerdict: number
}

export function versionedHistoryActivity(
  attempts: readonly VersionedInspectionHistoryAttempt[],
): VersionedHistoryActivityDay[] {
  const counts = new Map<string, ActivityCounts>()
  for (const attempt of attempts) {
    const key = formatSantiagoDayKey(attempt.submittedAt)
    const day = counts.get(key) ?? {
      label: formatSantiagoDayLabel(attempt.submittedAt),
      legacy: 0,
      passed: 0,
      failed: 0,
      withoutVerdict: 0,
    }
    if (attempt.answerSchema === 1) day.legacy += 1
    else day[configurableVerdict(attempt)] += 1
    counts.set(key, day)
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([key, day]) => ({ key, ...day }))
}
