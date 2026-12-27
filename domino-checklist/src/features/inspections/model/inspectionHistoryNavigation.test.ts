import { describe, expect, it } from 'vitest'
import {
  INSPECTION_HISTORY_PATH,
  inspectionAttemptPath,
  isInspectionAttemptId,
  legacyInspectionAttemptId,
} from './inspectionHistoryNavigation'

const attemptId = '11111111-1111-4111-8111-111111111111'
const mixedCaseId = 'ABCDEF12-3456-4789-8ABC-DEF012345678'

describe('inspection history navigation', () => {
  it('builds canonical lowercased detail paths under the history list', () => {
    expect(INSPECTION_HISTORY_PATH).toBe('/inspecciones')
    expect(inspectionAttemptPath(attemptId)).toBe(`/inspecciones/${attemptId}`)
    expect(inspectionAttemptPath(mixedCaseId)).toBe(`/inspecciones/${mixedCaseId.toLowerCase()}`)
  })

  it('accepts only complete UUID attempt identifiers', () => {
    expect(isInspectionAttemptId(attemptId)).toBe(true)
    expect(isInspectionAttemptId(mixedCaseId)).toBe(true)
    for (const value of [
      '', 'not-an-id', `${attemptId}0`, ` ${attemptId}`,
      '11111111-1111-4111-8111-11111111111g',
    ]) {
      expect(isInspectionAttemptId(value)).toBe(false)
    }
  })

  it('parses only exact legacy attempt hashes and normalizes the id', () => {
    expect(legacyInspectionAttemptId(`#inspection-attempt-${attemptId}`)).toBe(attemptId)
    expect(legacyInspectionAttemptId(`#inspection-attempt-${mixedCaseId}`)).toBe(mixedCaseId.toLowerCase())
    for (const hash of [
      '', '#', '#inspection-attempt-', '#inspection-attempt-not-an-id',
      `#inspection-attempt-${attemptId}x`, `#inspection-attempt-${attemptId}-extra`,
      `#other-${attemptId}`, `inspection-attempt-${attemptId}`, `#inspection-attempt-${attemptId}/edit`,
    ]) {
      expect(legacyInspectionAttemptId(hash)).toBeNull()
    }
  })
})
