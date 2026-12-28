import type {
  VersionedInspectionAnswerInput,
  VersionedInspectionOption,
  VersionedInspectionQuestion,
} from '../api/versionedInspectionsClient'
import { isBlankObservation } from './inspectionValidation'

export type VersionedInspectionDraft = {
  readonly optionId: string | null
  readonly observation: string
}

export type VersionedInspectionDrafts = Readonly<Record<string, VersionedInspectionDraft>>

export type VersionedInspectionDraftError = {
  readonly answer?: true
  readonly observation?: true
}

export type VersionedInspectionErrors = Readonly<Record<string, VersionedInspectionDraftError>>

export const EMPTY_VERSIONED_INSPECTION_DRAFT: VersionedInspectionDraft = {
  optionId: null,
  observation: '',
}

export function versionedDraftOf(
  drafts: VersionedInspectionDrafts,
  questionId: string,
): VersionedInspectionDraft {
  return drafts[questionId] ?? EMPTY_VERSIONED_INSPECTION_DRAFT
}

/** Resolves the draft's option by exact id inside its own question, never by label. */
export function selectedVersionedOption(
  question: VersionedInspectionQuestion,
  draft: VersionedInspectionDraft,
): VersionedInspectionOption | null {
  if (draft.optionId === null) return null
  return question.options.find((option) => option.id === draft.optionId) ?? null
}

/** The authoritative evaluator requires an observation only for `unfavorable`. */
export function observationRequiredFor(option: VersionedInspectionOption | null): boolean {
  return option?.outcome === 'unfavorable'
}

/**
 * Validates the first attempt's answers in the frozen order of `questions`:
 * every question needs one of its own opened options, an unfavorable option
 * needs a nonblank observation, and any other blank observation is no
 * observation. Text is kept verbatim.
 */
export function validateVersionedInspectionDrafts(
  questions: readonly VersionedInspectionQuestion[],
  drafts: VersionedInspectionDrafts,
): { readonly answers: readonly VersionedInspectionAnswerInput[]; readonly errors: VersionedInspectionErrors } {
  const errors: Record<string, VersionedInspectionDraftError> = {}
  const answers: VersionedInspectionAnswerInput[] = []
  for (const question of questions) {
    const draft = versionedDraftOf(drafts, question.id)
    const option = selectedVersionedOption(question, draft)
    if (option === null) {
      errors[question.id] = { answer: true }
      continue
    }
    if (observationRequiredFor(option) && isBlankObservation(draft.observation)) {
      errors[question.id] = { observation: true }
      continue
    }
    answers.push({
      question_id: question.id,
      option_id: option.id,
      observation: isBlankObservation(draft.observation) ? null : draft.observation,
    })
  }
  return { answers, errors }
}
