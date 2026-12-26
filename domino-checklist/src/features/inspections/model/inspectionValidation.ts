import type { InspectionAnswer, InspectionAnswerResult } from '../api/inspectionsClient'

/**
 * Unicode whitespace, including the code points the backend also rejects:
 * NBSP, NARROW NBSP, BOM and NEL. `\s` covers most of them, but not NEL.
 */
const BLANK = /^[\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$/

export type InspectionDraft = {
  readonly result: InspectionAnswerResult | null
  readonly observation: string
}

export type InspectionDrafts = Readonly<Record<number, InspectionDraft>>

export type InspectionDraftError = {
  readonly answer?: true
  readonly observation?: true
}

export type InspectionErrors = Readonly<Record<number, InspectionDraftError>>

export const EMPTY_INSPECTION_DRAFT: InspectionDraft = { result: null, observation: '' }

export function inspectionDraftOf(drafts: InspectionDrafts, index: number): InspectionDraft {
  return drafts[index] ?? EMPTY_INSPECTION_DRAFT
}

export function isBlankObservation(value: string): boolean {
  return BLANK.test(value)
}

/**
 * Validates the first attempt's answers in the frozen order of `items`: each
 * item has one required, named choice and its own observation, and a
 * «No conforme» needs a non-blank observation. An observation with no content
 * is no observation; text is kept verbatim.
 */
export function validateInspectionDrafts(
  items: readonly string[],
  drafts: InspectionDrafts,
): { readonly answers: readonly InspectionAnswer[]; readonly errors: InspectionErrors } {
  const errors: Record<number, InspectionDraftError> = {}
  const answers: InspectionAnswer[] = []
  for (const index of items.keys()) {
    const draft = inspectionDraftOf(drafts, index)
    if (draft.result === null) {
      errors[index] = { answer: true }
      continue
    }
    if (draft.result === 'no_conforme' && isBlankObservation(draft.observation)) {
      errors[index] = { observation: true }
      continue
    }
    answers.push({
      result: draft.result,
      observation: isBlankObservation(draft.observation) ? null : draft.observation,
    })
  }
  return { answers, errors }
}

/** Completed items and their percentage of the pinned checklist. */
export function inspectionProgress(
  items: readonly string[],
  drafts: InspectionDrafts,
): { readonly completed: number; readonly total: number; readonly percent: number } {
  const completed = items.reduce((count, _, index) => {
    const { result, observation } = inspectionDraftOf(drafts, index)
    return count + Number(result === 'conforme' || (result === 'no_conforme' && !isBlankObservation(observation)))
  }, 0)
  const total = items.length
  const percent = total ? Math.floor(completed / total * 100) : 0
  return { completed, total, percent }
}
