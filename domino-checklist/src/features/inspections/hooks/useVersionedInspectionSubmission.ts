import { useLayoutEffect, useRef, useState } from 'react'
import type {
  VersionedInspectionAnswerInput,
  VersionedInspectionsClient,
  VersionedInspectionsFailureReason,
  VersionedInspectionsResult,
  VersionedOpenedInspection,
  VersionedOpenedInspectionV2,
  VersionedSubmittedInspection,
} from '../api/versionedInspectionsClient'

/** The v2-only client surface this controller is allowed to call. */
export type VersionedInspectionSubmissionClient = Pick<VersionedInspectionsClient, 'open' | 'submit'>

export type VersionedInspectionSubmissionRejection =
  | 'invalid'
  | 'stale'
  | 'unauthorized'
  | 'wrong-lane'
  | 'unsupported'

export type VersionedInspectionSubmissionUncertainty = 'already-submitted' | 'unconfirmed'

export type VersionedInspectionSubmissionRead = 'pending' | 'mismatch' | 'failed'

export type VersionedInspectionSubmissionPhase =
  | { readonly kind: 'editing' }
  | { readonly kind: 'sending' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'confirmed'; readonly snapshot: VersionedOpenedInspectionV2 }
  | { readonly kind: 'rejected'; readonly reason: VersionedInspectionSubmissionRejection }
  | {
      readonly kind: 'uncertain'
      readonly reason: VersionedInspectionSubmissionUncertainty
      readonly read: VersionedInspectionSubmissionRead
      /** Present when the read-back open itself returned a tagged failure. */
      readonly readFailure?: VersionedInspectionsFailureReason
      /** Attempt id returned by submit, which every read-back must still match. */
      readonly expectedAttemptId?: string
    }

export type VersionedInspectionSubmissionController = {
  readonly phase: VersionedInspectionSubmissionPhase
  readonly editable: boolean
  readonly locked: boolean
  readonly canRetryRead: boolean
  readonly send: (answers: readonly VersionedInspectionAnswerInput[]) => Promise<void>
  /** Explicit read-only retry: calls `open` only and never submits again. */
  readonly retryRead: () => Promise<void>
}

type Source = {
  readonly identity: string
  readonly client: VersionedInspectionSubmissionClient
}

type SubmissionState = Source & {
  readonly phase: VersionedInspectionSubmissionPhase
}

type ReadMatch =
  | { readonly kind: 'confirmed'; readonly snapshot: VersionedOpenedInspectionV2 }
  | { readonly kind: 'pending' }
  | { readonly kind: 'mismatch' }

type ReadSettlement =
  | { readonly read: 'pending' }
  | { readonly read: 'mismatch' }
  | { readonly read: 'failed'; readonly readFailure: VersionedInspectionsFailureReason }

function assignmentIdentity(scopeKey: string, assignment: VersionedOpenedInspectionV2): string {
  return JSON.stringify([
    scopeKey,
    assignment.answerSchema,
    assignment.id,
    assignment.version,
    assignment.templateVersionId,
    assignment.attemptId ?? '',
    assignment.submittedAt ?? '',
  ])
}

function initialPhaseOf(assignment: VersionedOpenedInspectionV2): VersionedInspectionSubmissionPhase {
  // Defensive runtime lane guard: only a ready schema 2 open can send.
  const schema: number = assignment.answerSchema
  if (schema !== 2) return { kind: 'rejected', reason: 'wrong-lane' }
  const unsent = assignment.attemptId === null && assignment.submittedAt === null
    && assignment.answers === null && assignment.auditResult === null
  if (unsent) return { kind: 'editing' }
  if (assignment.attemptId !== null && assignment.submittedAt !== null && assignment.answers !== null) {
    return { kind: 'confirmed', snapshot: assignment }
  }
  return { kind: 'rejected', reason: 'unsupported' }
}

function matchRead(
  opened: VersionedOpenedInspection,
  pinned: VersionedOpenedInspectionV2,
  expectedAttemptId: string | undefined,
): ReadMatch {
  if (opened.answerSchema !== 2) return { kind: 'mismatch' }
  if (opened.id !== pinned.id) return { kind: 'mismatch' }
  if (opened.version !== pinned.version) return { kind: 'mismatch' }
  if (opened.templateVersionId !== pinned.templateVersionId) return { kind: 'mismatch' }
  const unstarted = opened.attemptId === null && opened.submittedAt === null
    && opened.answers === null && opened.auditResult === null
  if (unstarted) {
    return expectedAttemptId === undefined ? { kind: 'pending' } : { kind: 'mismatch' }
  }
  if (opened.attemptId === null || opened.submittedAt === null || opened.answers === null) {
    return { kind: 'mismatch' }
  }
  if (!Array.isArray(opened.answers) || opened.answers.length === 0) return { kind: 'mismatch' }
  if (expectedAttemptId !== undefined && opened.attemptId !== expectedAttemptId) {
    return { kind: 'mismatch' }
  }
  return { kind: 'confirmed', snapshot: opened }
}

/**
 * V2-only worker submission controller for one already opened schema 2
 * assignment. Mount it keyed by a caller-owned `scopeKey` identifying the
 * signed-in user, session and source view (or pass a stable `scopeKey` and
 * remount on identity changes); changing that key, the scoped client or the
 * pinned assignment invalidates pending work and hides previous results.
 * Only `editing`, and `rejected` with reason `invalid`, are editable. Every
 * other phase stays read-only for this scope, and an uncertain write is only
 * ever followed by an explicit read-only `retryRead`.
 */
export function useVersionedInspectionSubmission({
  scopeKey,
  assignment,
  client,
}: {
  /** Caller-owned identity for the signed-in user, session and source view. */
  readonly scopeKey: string
  /** Already opened schema 2 assignment; its pinned identity is never rewritten. */
  readonly assignment: VersionedOpenedInspectionV2
  /** Scoped v2 client exposing only `open` and `submit`. */
  readonly client: VersionedInspectionSubmissionClient
}): VersionedInspectionSubmissionController {
  const identity = assignmentIdentity(scopeKey, assignment)
  const initial = initialPhaseOf(assignment)
  const [submission, setSubmission] = useState<SubmissionState>({ identity, client, phase: initial })
  const phaseRef = useRef<VersionedInspectionSubmissionPhase>(initial)
  const source = useRef<Source>({ identity, client })
  const session = useRef(0)
  const lock = useRef<number | null>(null)
  const mounted = useRef(true)

  function setPhase(next: VersionedInspectionSubmissionPhase) {
    phaseRef.current = next
    setSubmission((current) => ({ ...current, phase: next }))
  }

  useLayoutEffect(() => {
    mounted.current = true
    if (source.current.identity === identity && source.current.client === client) return
    source.current = { identity, client }
    // A different user/session/source, client or pinned assignment abandons pending work.
    session.current += 1
    lock.current = null
    const next = initialPhaseOf(assignment)
    phaseRef.current = next
    setSubmission({ identity, client, phase: next })
  }, [assignment, client, identity])

  useLayoutEffect(() => () => {
    // Unmount abandons pending writes and read-backs without updating a disposed view.
    mounted.current = false
    session.current += 1
    lock.current = null
  }, [])

  function settle(token: number, next: VersionedInspectionSubmissionPhase) {
    if (session.current !== token) return
    lock.current = null
    setPhase(next)
  }

  function settleUncertain(
    token: number,
    reason: VersionedInspectionSubmissionUncertainty,
    read: ReadSettlement,
    expectedAttemptId: string | undefined,
  ) {
    const next = {
      kind: 'uncertain',
      reason,
      read: read.read,
      ...(read.read === 'failed' ? { readFailure: read.readFailure } : {}),
      ...(expectedAttemptId !== undefined ? { expectedAttemptId } : {}),
    } as const
    settle(token, next)
  }

  async function readBack(
    token: number,
    reason: VersionedInspectionSubmissionUncertainty,
    expectedAttemptId: string | undefined,
  ): Promise<void> {
    if (session.current !== token) return
    setPhase({ kind: 'checking' })
    let opened: VersionedInspectionsResult<VersionedOpenedInspection>
    try {
      opened = await client.open(assignment.id)
    } catch {
      if (session.current !== token) return
      settleUncertain(token, reason, { read: 'failed', readFailure: 'unconfirmed' }, expectedAttemptId)
      return
    }
    if (session.current !== token) return
    if (!opened.ok) {
      settleUncertain(token, reason, { read: 'failed', readFailure: opened.reason }, expectedAttemptId)
      return
    }
    const match = matchRead(opened.data, assignment, expectedAttemptId)
    if (match.kind === 'confirmed') {
      settle(token, { kind: 'confirmed', snapshot: match.snapshot })
      return
    }
    settleUncertain(token, reason, { read: match.kind }, expectedAttemptId)
  }

  async function send(answers: readonly VersionedInspectionAnswerInput[]): Promise<void> {
    if (!mounted.current) return
    if (source.current.identity !== identity || source.current.client !== client) return
    const current = phaseRef.current
    const sendable = current.kind === 'editing'
      || (current.kind === 'rejected' && current.reason === 'invalid')
    if (!sendable || initial.kind !== 'editing') return
    // Synchronous lock before any await or write: one click is one v2 POST.
    if (lock.current !== null) return
    const token = session.current
    lock.current = token
    setPhase({ kind: 'sending' })
    const pinned = assignment
    const reader = client

    let sent: VersionedInspectionsResult<VersionedSubmittedInspection>
    try {
      sent = await reader.submit({ assignmentId: pinned.id, answers })
    } catch {
      if (session.current !== token) return
      await readBack(token, 'unconfirmed', undefined)
      return
    }
    if (session.current !== token) return

    if (sent.ok) {
      // A submitted attempt id is not a confirmation: read the same assignment back.
      await readBack(token, 'unconfirmed', sent.data.id)
      return
    }
    if (sent.reason === 'already-submitted') {
      await readBack(token, 'already-submitted', undefined)
      return
    }
    if (sent.reason === 'unconfirmed') {
      await readBack(token, 'unconfirmed', undefined)
      return
    }
    // Definite rejection is never retried automatically; only invalid returns to editable.
    settle(token, { kind: 'rejected', reason: sent.reason })
  }

  async function retryRead(): Promise<void> {
    if (!mounted.current) return
    if (source.current.identity !== identity || source.current.client !== client) return
    const current = phaseRef.current
    if (current.kind !== 'uncertain') return
    if (lock.current !== null) return
    const token = session.current
    lock.current = token
    await readBack(token, current.reason, current.expectedAttemptId)
  }

  // The first render for a new source must not expose the prior source's phase
  // (for example a confirmed snapshot under another assignment's id).
  const currentSource = submission.identity === identity && submission.client === client
  const viewPhase = currentSource ? submission.phase : initial
  const editable = viewPhase.kind === 'editing'
    || (viewPhase.kind === 'rejected' && viewPhase.reason === 'invalid')

  return {
    phase: viewPhase,
    editable,
    locked: !editable,
    canRetryRead: viewPhase.kind === 'uncertain',
    send,
    retryRead,
  }
}
