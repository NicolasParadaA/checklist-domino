import type {
  InspectionsResult,
  OpenedInspection,
  SubmittedInspection,
  SubmitInspectionInput,
} from '../api/inspectionsClient'

/**
 * The adapter seams the detail uses: `submit` is the adapter's own one-POST
 * contract, `readAttempt` is a read of the same assignment.
 */
export type InspectionSubmission = {
  readonly submit: (input: SubmitInspectionInput) => Promise<InspectionsResult<SubmittedInspection>>
  readonly readAttempt: (assignmentId: string) => Promise<InspectionsResult<OpenedInspection>>
}

export type InspectionAttempt = {
  readonly attemptId: string
  readonly submittedAt: string | null
}

export type InspectionPhase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'checking' }
  | ({ readonly kind: 'confirmed' } & InspectionAttempt)
  | { readonly kind: 'uncertain' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'stale' }
  | { readonly kind: 'unauthorized' }

export type InspectionFeedbackKey = 'not-sent' | 'unconfirmed' | 'invalid' | 'stale' | 'unauthorized'

export type InspectionFeedback = {
  readonly severity: 'info' | 'warning' | 'error'
  readonly messageKey: InspectionFeedbackKey
}

/** An already sent assignment opens confirmed; anything else starts editable. */
export function initialPhase(inspection: OpenedInspection): InspectionPhase {
  if (inspection.attemptId === null || inspection.submittedAt === null) return { kind: 'editing' }
  return { kind: 'confirmed', attemptId: inspection.attemptId, submittedAt: inspection.submittedAt }
}

/** The single feedback slot, so two messages never describe the same state. */
export function feedbackOf(phase: InspectionPhase): InspectionFeedback | null {
  switch (phase.kind) {
    case 'editing':
      return { severity: 'info', messageKey: 'not-sent' }
    case 'uncertain':
      return { severity: 'warning', messageKey: 'unconfirmed' }
    case 'invalid':
      return { severity: 'error', messageKey: 'invalid' }
    case 'stale':
      return { severity: 'error', messageKey: 'stale' }
    case 'unauthorized':
      return { severity: 'error', messageKey: 'unauthorized' }
    default:
      // Sending, checking and a confirmed send speak through their own slot.
      return null
  }
}

/** Only this assignment's own stored attempt may confirm, and only with its real time. */
export function storedAttempt(
  opened: OpenedInspection,
  assignmentId: string,
  expectedAttemptId?: string,
): InspectionAttempt | null {
  if (opened.id !== assignmentId) return null
  if (opened.attemptId === null || opened.submittedAt === null) return null
  if (expectedAttemptId !== undefined && opened.attemptId !== expectedAttemptId) return null
  return { attemptId: opened.attemptId, submittedAt: opened.submittedAt }
}

export function confirmedPhase(attempt: InspectionAttempt): InspectionPhase {
  return { kind: 'confirmed', ...attempt }
}

/** A definite rejection is never retried by itself. */
export function definiteRejectionPhase(reason: 'invalid' | 'stale' | 'unauthorized'): InspectionPhase {
  if (reason === 'invalid') return { kind: 'invalid' }
  if (reason === 'stale') return { kind: 'stale' }
  return { kind: 'unauthorized' }
}

/** A recovering detail can verify without a form; a stored attempt takes precedence. */
export function activeInspectionPhase(phase: InspectionPhase, recovering: boolean): InspectionPhase {
  return recovering && phase.kind === 'editing' ? { kind: 'uncertain' } : phase
}

export function visibleInspectionPhase(
  phase: InspectionPhase,
  fromRead: InspectionPhase,
  canCheck: boolean,
  hasStoredAttempt: boolean,
): InspectionPhase {
  return !canCheck || hasStoredAttempt ? fromRead : phase
}

/** Re-checking keeps an untouched draft editable, otherwise it keeps the doubt open. */
export function checkFallbackPhase(phase: InspectionPhase): InspectionPhase {
  return phase.kind === 'editing' ? { kind: 'editing' } : { kind: 'uncertain' }
}

/** A confirmed attempt is never editable again; an answered draft survives a rejection. */
export function inspectionLocked(submission: InspectionSubmission | undefined, shown: InspectionPhase): boolean {
  return submission === undefined || (shown.kind !== 'editing' && shown.kind !== 'invalid')
}
