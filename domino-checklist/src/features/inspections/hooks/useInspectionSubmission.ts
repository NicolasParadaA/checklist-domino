import { useLayoutEffect, useRef, useState } from 'react'
import type {
  InspectionAnswer,
  InspectionsResult,
  OpenedInspection,
  SubmittedInspection,
} from '../api/inspectionsClient'
import {
  activeInspectionPhase,
  checkFallbackPhase,
  confirmedPhase,
  definiteRejectionPhase,
  feedbackOf,
  initialPhase,
  inspectionLocked,
  storedAttempt,
  visibleInspectionPhase,
  type InspectionAttempt,
  type InspectionFeedback,
  type InspectionPhase,
  type InspectionSubmission,
} from '../model/inspectionSubmission'

export function useInspectionSubmission({
  inspection,
  submission,
  verification,
  recovering = false,
  onConfirmed,
}: {
  inspection: OpenedInspection
  /** Optional: without it the detail never sends. */
  submission?: InspectionSubmission
  /** Allows recovery after the adapter loses write capability. */
  verification?: Pick<InspectionSubmission, 'readAttempt'>
  /** A previous detail started a send whose outcome still needs verification. */
  recovering?: boolean
  /** Called once, when a send is really confirmed, so a caller may refresh. */
  onConfirmed?: (confirmed: OpenedInspection) => void
}): {
  shown: InspectionPhase
  feedback: InspectionFeedback | null
  status: 'sending' | 'checking' | null
  locked: boolean
  showSubmissionForm: boolean
  send: (answers: readonly InspectionAnswer[]) => Promise<void>
  checkAgain: () => Promise<void>
} {
  const id = inspection.id
  const fromRead = initialPhase(inspection)
  const hasStoredAttempt = fromRead.kind === 'confirmed'
  const [phase, setPhase] = useState<InspectionPhase>(() => fromRead)
  const [shownId, setShownId] = useState(id)
  /** Bumped whenever a different snapshot takes over or the detail unmounts. */
  const session = useRef(0)
  /** The send currently in flight; the guard is synchronous, so one click is one POST. */
  const pending = useRef<number | null>(null)
  const notified = useRef(phase.kind === 'confirmed')

  // A different assignment is another detail: no state of the old one survives.
  if (shownId !== id) {
    setShownId(id)
    setPhase(fromRead)
  } else if (fromRead.kind === 'confirmed' && (
    phase.kind !== 'confirmed' || phase.attemptId !== fromRead.attemptId || phase.submittedAt !== fromRead.submittedAt
  )) {
    setPhase(fromRead)
  }

  useLayoutEffect(() => () => {
    // A new assignment, stored-attempt snapshot or unmount abandons pending UI work.
    session.current += 1
    pending.current = null
    notified.current = false
  }, [id, hasStoredAttempt])

  function confirm(attempt: InspectionAttempt) {
    setPhase(confirmedPhase(attempt))
    if (notified.current) return
    notified.current = true
    onConfirmed?.({ ...inspection, ...attempt })
  }

  async function readBack(
    client: Pick<InspectionSubmission, 'readAttempt'>,
    token: number,
    fallback: InspectionPhase,
    expectedAttemptId?: string,
  ) {
    const assignmentId = id
    // Only a read of the same assignment may settle a doubt about the send.
    setPhase((current) => (current.kind === 'confirmed' ? current : { kind: 'checking' }))
    let read: InspectionsResult<OpenedInspection> | undefined
    try {
      read = await client.readAttempt(assignmentId)
    } catch {
      // A rejected read settles nothing, just like an unconfirmed read result.
    }
    if (session.current !== token) return
    pending.current = null
    const stored = read?.ok ? storedAttempt(read.data, assignmentId, expectedAttemptId) : null
    if (stored) {
      confirm(stored)
      return
    }
    // Nothing stored: a confirmed send is never downgraded and no time invented.
    setPhase(fallback)
  }

  async function send(answers: readonly InspectionAnswer[]) {
    const client = submission
    if (!client || recovering || hasStoredAttempt || pending.current !== null) return
    const assignmentId = id
    const token = ++session.current
    pending.current = token
    setPhase({ kind: 'sending' })

    let sent: InspectionsResult<SubmittedInspection>
    try {
      sent = await client.submit({ assignmentId, answers })
    } catch {
      if (session.current !== token) return
      // A rejected promise does not prove that the POST was not stored.
      await readBack(client, token, { kind: 'uncertain' })
      return
    }
    if (session.current !== token) return

    if (sent.ok) {
      // A valid attempt id confirms the send; the stored time only comes from a read.
      const sentId = sent.data.id
      confirm({ attemptId: sentId, submittedAt: null })
      // The callback may have closed or replaced this detail already: then nothing more
      // is read for a view that no longer exists.
      if (session.current !== token) return
      await readBack(client, token, { kind: 'confirmed', attemptId: sentId, submittedAt: null }, sentId)
      return
    }

    if (sent.reason === 'already-submitted' || sent.reason === 'unconfirmed') {
      // The write may already be stored and a lost response is not a failure:
      // one read settles it, never a blind second POST.
      await readBack(client, token, { kind: 'uncertain' })
      return
    }

    // A definite rejection is never retried by itself.
    pending.current = null
    setPhase(definiteRejectionPhase(sent.reason))
  }

  async function checkAgain() {
    const client = submission ?? verification
    if (!client || hasStoredAttempt || pending.current !== null) return
    const token = ++session.current
    pending.current = token
    await readBack(client, token, checkFallbackPhase(phase))
  }

  // Plain read-only reflects props; a recovering detail can verify without a form.
  // A stored attempt always takes precedence over an unfinished check.
  const canCheck = submission !== undefined || (recovering && verification !== undefined)
  const activePhase = activeInspectionPhase(phase, recovering)
  const shown = visibleInspectionPhase(activePhase, fromRead, canCheck, hasStoredAttempt)
  const feedback = feedbackOf(shown)
  const status = shown.kind === 'sending' ? 'sending' : shown.kind === 'checking' ? 'checking' : null
  const locked = inspectionLocked(submission, shown)

  return {
    shown,
    feedback,
    status,
    locked,
    showSubmissionForm: submission !== undefined && shown.kind !== 'confirmed',
    send,
    checkAgain,
  }
}
