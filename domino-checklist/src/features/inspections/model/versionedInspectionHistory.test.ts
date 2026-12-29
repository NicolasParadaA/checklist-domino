import { describe, expect, it } from 'vitest'
import type { VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import type {
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
} from '../api/versionedInspectionHistoryClient'
import {
  configurableHistoryMetrics,
  versionedHistoryActivity,
} from './versionedInspectionHistory'

const storedAnswer: VersionedStoredAnswer = {
  question_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  option_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  prompt: '¿Extintor vigente?',
  label: 'Conforme',
  outcome: 'favorable',
  credit: 'full',
  weight: 10,
  observation: null,
}

function legacy(no: number, submittedAt = '2026-01-10T15:00:00Z'): VersionedInspectionHistoryAttemptV1 {
  return {
    workerId: '44444444-4444-4444-8444-444444444444',
    assignmentId: '99999999-9999-4999-8999-999999999999',
    attemptId: `11111111-1111-4111-8111-11111111111${no}`,
    attemptNo: no,
    templateVersionId: '22222222-2222-4222-8222-222222222222',
    title: 'Montacargas',
    area: 'vehicles',
    version: 3,
    items: ['Baliza'],
    answers: [{ result: 'conforme', observation: null }],
    status: 'submitted',
    submittedAt,
    answerSchema: 1,
    auditResult: null,
  }
}

function configurable(
  no: number,
  auditResult: VersionedInspectionHistoryAttemptV2['auditResult'],
  submittedAt = '2026-01-10T15:00:00Z',
): VersionedInspectionHistoryAttemptV2 {
  return {
    workerId: '55555555-5555-4555-8555-555555555555',
    assignmentId: '99999999-9999-4999-8999-999999999998',
    attemptId: `33333333-3333-4333-8333-33333333333${no}`,
    attemptNo: no,
    templateVersionId: '44444444-4444-4444-8444-444444444445',
    title: 'Montacargas configurable',
    area: 'vehicles',
    version: 4,
    items: [storedAnswer.prompt],
    answers: [storedAnswer],
    status: 'submitted',
    submittedAt,
    answerSchema: 2,
    auditResult,
  }
}

const passedAudit = {
  earned_points: 10,
  max_points: 10,
  passing_percent: 80,
  percentage: 100,
  verdict: 'passed',
} as const

describe('versioned inspection history model', () => {
  it('counts only configurable attempts and reads stored audit verdicts without recalculating', () => {
    const attempts = [
      legacy(1),
      configurable(2, passedAudit),
      configurable(3, { ...passedAudit, earned_points: 5, percentage: 50, verdict: 'failed' }),
      configurable(4, { ...passedAudit, earned_points: 0, max_points: 0, percentage: null, verdict: null }),
      configurable(5, null),
    ]
    expect(configurableHistoryMetrics(attempts)).toEqual({
      attempts: 4,
      passed: 1,
      failed: 1,
      withoutVerdict: 2,
    })
  })

  it('groups attempt activity by Santiago day with legacy and audit results kept as separate series', () => {
    const attempts = [
      legacy(1),
      configurable(2, passedAudit),
      configurable(3, { ...passedAudit, percentage: 0, verdict: 'failed' }, '2026-01-11T15:00:00Z'),
      configurable(4, null, '2026-01-11T15:00:00Z'),
    ]
    expect(versionedHistoryActivity(attempts)).toEqual([
      {
        key: '2026-01-10',
        label: '10 de enero',
        legacy: 1,
        passed: 1,
        failed: 0,
        withoutVerdict: 0,
      },
      {
        key: '2026-01-11',
        label: '11 de enero',
        legacy: 0,
        passed: 0,
        failed: 1,
        withoutVerdict: 1,
      },
    ])
  })
})
