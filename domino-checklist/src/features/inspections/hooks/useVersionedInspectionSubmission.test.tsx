import { useLayoutEffect } from 'react'
import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import type {
  VersionedInspectionAnswerInput,
  VersionedInspectionQuestion,
  VersionedInspectionsClient,
  VersionedInspectionsResult,
  VersionedOpenedInspection,
  VersionedOpenedInspectionV2,
  VersionedSubmittedInspection,
} from '../api/versionedInspectionsClient'
import {
  useVersionedInspectionSubmission,
  type VersionedInspectionSubmissionClient,
  type VersionedInspectionSubmissionPhase,
} from './useVersionedInspectionSubmission'

const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const otherAssignmentId = 'b7c8d9e0-1111-4222-8333-444455556666'
const templateVersionId = 'c1111111-1111-4111-8111-111111111111'
const otherTemplateVersionId = 'c2222222-2222-4222-8222-222222222222'
const attemptId = 'd2222222-2222-4222-8222-222222222222'
const otherAttemptId = 'd3333333-3333-4333-8333-333333333333'
const submittedAt = '2026-12-12T10:11:12.123456+00:00'
const questionId = 'e3333333-3333-4333-8333-333333333333'
const optionId = 'f5555555-5555-4555-8555-555555555555'
const scopeKey = 'user-1:session-1:assignments'

const questions: readonly VersionedInspectionQuestion[] = [
  {
    id: questionId,
    prompt: 'Extintor',
    options: [{ id: optionId, label: 'Conforme', outcome: 'favorable' }],
  },
]

const answers: readonly VersionedInspectionAnswerInput[] = [
  { question_id: questionId, option_id: optionId, observation: null },
]

const storedAnswers: readonly VersionedStoredAnswer[] = [
  {
    question_id: questionId,
    option_id: optionId,
    prompt: 'Extintor',
    label: 'Conforme',
    outcome: 'favorable',
    credit: 'full',
    weight: 10,
    observation: null,
  },
]

const auditResult: VersionedAuditResult = {
  earned_points: 10,
  max_points: 10,
  passing_percent: 80,
  percentage: 100,
  verdict: 'passed',
}

function unsent(overrides: Partial<VersionedOpenedInspectionV2> = {}): VersionedOpenedInspectionV2 {
  return {
    answerSchema: 2,
    id: assignmentId,
    title: 'Montacargas',
    area: 'vehicles',
    version: 2,
    dueOn: '2026-12-12',
    templateVersionId,
    attemptId: null,
    submittedAt: null,
    questions,
    answers: null,
    auditResult: null,
    ...overrides,
  }
}

function submitted(overrides: Partial<VersionedOpenedInspectionV2> = {}): VersionedOpenedInspectionV2 {
  return unsent({
    attemptId,
    submittedAt,
    answers: storedAnswers,
    auditResult,
    ...overrides,
  })
}

const legacyOpened = {
  answerSchema: 1,
  id: assignmentId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  dueOn: '2026-12-12',
  templateVersionId,
  attemptId,
  submittedAt,
  items: ['Extintor'],
} as const

type Props = {
  readonly scopeKey: string
  readonly assignment: VersionedOpenedInspectionV2
  readonly client: VersionedInspectionSubmissionClient
}

type Submit = VersionedInspectionsClient['submit']
type Open = VersionedInspectionsClient['open']

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function renderSubmission(
  client: VersionedInspectionSubmissionClient,
  overrides: Partial<Omit<Props, 'client'>> = {},
) {
  const initial: Props = { scopeKey, assignment: unsent(), ...overrides, client }
  return {
    ...renderHook(
      (props: Props) => useVersionedInspectionSubmission(props),
      { initialProps: initial },
    ),
    initial,
  }
}

it('starts editable from an unsent schema 2 open without network calls', () => {
  const open = vi.fn<Open>()
  const submit = vi.fn<Submit>()
  const { result } = renderSubmission({ open, submit })

  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(result.current.editable).toBe(true)
  expect(result.current.locked).toBe(false)
  expect(result.current.canRetryRead).toBe(false)
  expect(open).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
})

it('starts confirmed from an already submitted open and ignores send or retry triggers', async () => {
  const snapshot = submitted()
  const open = vi.fn<Open>()
  const submit = vi.fn<Submit>()
  const { result } = renderSubmission({ open, submit }, { assignment: snapshot })

  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
  expect(result.current.editable).toBe(false)
  expect(result.current.locked).toBe(true)
  expect(result.current.canRetryRead).toBe(false)

  await act(async () => {
    await result.current.send(answers)
    await result.current.retryRead()
  })
  expect(open).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
})

it.each([
  [
    'a legacy schema 1 open',
    legacyOpened as unknown as VersionedOpenedInspectionV2,
    { kind: 'rejected', reason: 'wrong-lane' },
  ],
  [
    'a submitted open without stored answers',
    unsent({ attemptId, submittedAt }),
    { kind: 'rejected', reason: 'unsupported' },
  ],
  [
    'an unsent open with stored answers',
    unsent({ answers: storedAnswers }),
    { kind: 'rejected', reason: 'unsupported' },
  ],
] as const)('refuses to send or read from %s', async (_label, assignment, expected) => {
  const open = vi.fn<Open>()
  const submit = vi.fn<Submit>()
  const { result } = renderSubmission({ open, submit }, { assignment })

  expect(result.current.phase).toEqual(expected)
  expect(result.current.editable).toBe(false)
  expect(result.current.locked).toBe(true)
  expect(result.current.canRetryRead).toBe(false)

  await act(async () => {
    await result.current.send(answers)
    await result.current.retryRead()
  })
  expect(open).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
})

it('sends once to the pinned assignment and confirms only through a matching authoritative read-back', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const read = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const open = vi.fn<Open>(() => read.promise)
  const snapshot = submitted()
  const { result } = renderSubmission({ open, submit })

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })

  expect(result.current.phase).toEqual({ kind: 'sending' })
  expect(result.current.editable).toBe(false)
  expect(result.current.locked).toBe(true)
  expect(submit).toHaveBeenCalledExactlyOnceWith({ assignmentId, answers })
  expect(open).not.toHaveBeenCalled()

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
  })

  expect(result.current.phase).toEqual({ kind: 'checking' })
  expect(result.current.editable).toBe(false)
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(submit).toHaveBeenCalledTimes(1)

  await act(async () => {
    read.resolve({ ok: true, data: snapshot })
    await settling
  })

  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
  if (result.current.phase.kind === 'confirmed') {
    expect(result.current.phase.snapshot).toBe(snapshot)
  }
  expect(result.current.editable).toBe(false)
  expect(result.current.locked).toBe(true)
  expect(result.current.canRetryRead).toBe(false)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
})

it('takes the lock before any await to stop same-turn and reentrant submissions', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const read = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const resend: { current?: () => Promise<void> } = {}
  const submit = vi.fn<Submit>(() => {
    void resend.current?.()
    return sent.promise
  })
  const open = vi.fn<Open>(() => read.promise)
  const view = renderSubmission({ open, submit })
  resend.current = () => view.result.current.send(answers)

  let first = Promise.resolve()
  let second = Promise.resolve()
  let retry = Promise.resolve()
  act(() => {
    first = view.result.current.send(answers)
    second = view.result.current.send(answers)
    retry = view.result.current.retryRead()
  })

  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
  expect(view.result.current.phase).toEqual({ kind: 'sending' })

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
  })
  expect(open).toHaveBeenCalledTimes(1)

  await act(async () => {
    read.resolve({ ok: true, data: submitted() })
    await Promise.all([first, second, retry])
  })
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
  expect(view.result.current.phase).toEqual({ kind: 'confirmed', snapshot: submitted() })
})

it('settles already-submitted through immediate read-back without a second POST', async () => {
  const snapshot = submitted({ attemptId: otherAttemptId })
  const submit = vi.fn<Submit>(async () => ({ ok: false, reason: 'already-submitted' }))
  const open = vi.fn<Open>(async () => ({ ok: true, data: snapshot }))
  const { result } = renderSubmission({ open, submit })

  await act(async () => {
    await result.current.send(answers)
  })

  expect(submit).toHaveBeenCalledExactlyOnceWith({ assignmentId, answers })
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
  expect(result.current.editable).toBe(false)
  expect(result.current.canRetryRead).toBe(false)
})

it.each([
  [
    'an unconfirmed submit with a still pending read',
    () => vi.fn<Submit>(async () => ({ ok: false, reason: 'unconfirmed' })),
    () => vi.fn<Open>(async () => ({ ok: true, data: unsent() })),
    { kind: 'uncertain', reason: 'unconfirmed', read: 'pending' },
  ],
  [
    'a thrown submit with an unavailable read',
    () => vi.fn<Submit>(async () => { throw new Error('lost response') }),
    () => vi.fn<Open>(async () => ({ ok: false, reason: 'unauthorized' })),
    { kind: 'uncertain', reason: 'unconfirmed', read: 'failed', readFailure: 'unauthorized' },
  ],
  [
    'a thrown submit with a thrown read',
    () => vi.fn<Submit>(async () => { throw new Error('lost response') }),
    () => vi.fn<Open>(async () => { throw new Error('offline') }),
    { kind: 'uncertain', reason: 'unconfirmed', read: 'failed', readFailure: 'unconfirmed' },
  ],
  [
    'an already-submitted submit with a mismatched pinned version',
    () => vi.fn<Submit>(async () => ({ ok: false, reason: 'already-submitted' })),
    () => vi.fn<Open>(async () => ({ ok: true, data: submitted({ version: 3 }) })),
    { kind: 'uncertain', reason: 'already-submitted', read: 'mismatch' },
  ],
] as const)(
  'keeps the write non-editable after %s',
  async (_label, submitFactory, openFactory, expected: VersionedInspectionSubmissionPhase) => {
    const submit = submitFactory()
    const open = openFactory()
    const { result } = renderSubmission({ open, submit })

    await act(async () => {
      await result.current.send(answers)
    })

    expect(result.current.phase).toEqual(expected)
    expect(result.current.editable).toBe(false)
    expect(result.current.locked).toBe(true)
    expect(result.current.canRetryRead).toBe(true)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)

    await act(async () => {
      await result.current.send(answers)
    })
    expect(submit).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)
  },
)

it.each([
  ['another assignment', submitted({ id: otherAssignmentId })],
  ['another pinned version', submitted({ version: 3 })],
  ['another template version', submitted({ templateVersionId: otherTemplateVersionId })],
  ['another attempt', submitted({ attemptId: otherAttemptId })],
  ['a still unsent open', unsent()],
  [
    'a legacy v1 open',
    legacyOpened as unknown as VersionedOpenedInspection,
  ],
] as const)('keeps the write uncertain when read-back returns %s', async (_label, readData) => {
  const submit = vi.fn<Submit>(async () => ({ ok: true, data: { id: attemptId } }))
  const open = vi.fn<Open>(async () => ({ ok: true, data: readData }))
  const { result } = renderSubmission({ open, submit })

  await act(async () => {
    await result.current.send(answers)
  })

  expect(result.current.phase).toEqual({
    kind: 'uncertain',
    reason: 'unconfirmed',
    read: 'mismatch',
    expectedAttemptId: attemptId,
  })
  expect(result.current.editable).toBe(false)
  expect(result.current.locked).toBe(true)
  expect(result.current.canRetryRead).toBe(true)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
})

it('retries read-back only, locks same-turn retries, and confirms once the read matches', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const firstRead = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const retryRead = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const open = vi.fn<Open>()
    .mockImplementationOnce(() => firstRead.promise)
    .mockImplementationOnce(() => retryRead.promise)
  const snapshot = submitted()
  const { result } = renderSubmission({ open, submit })

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })

  await act(async () => {
    sent.resolve({ ok: false, reason: 'unconfirmed' })
  })
  expect(result.current.phase).toEqual({ kind: 'checking' })
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)

  await act(async () => {
    firstRead.resolve({ ok: true, data: unsent() })
    await settling
  })
  expect(result.current.phase).toEqual({ kind: 'uncertain', reason: 'unconfirmed', read: 'pending' })
  expect(result.current.canRetryRead).toBe(true)

  let retryOne = Promise.resolve()
  let retryTwo = Promise.resolve()
  act(() => {
    retryOne = result.current.retryRead()
    retryTwo = result.current.retryRead()
  })

  expect(open).toHaveBeenCalledTimes(2)
  expect(open).toHaveBeenNthCalledWith(2, assignmentId)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toEqual({ kind: 'checking' })
  expect(result.current.canRetryRead).toBe(false)

  await act(async () => {
    retryRead.resolve({ ok: true, data: snapshot })
    await Promise.all([retryOne, retryTwo])
  })

  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
  expect(open).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenCalledTimes(1)

  await act(async () => {
    await result.current.retryRead()
  })
  expect(open).toHaveBeenCalledTimes(2)
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
})

it('keeps the submit attempt id through mismatched reads and retries until that attempt is stored', async () => {
  const wrongAttempt = submitted({ attemptId: otherAttemptId })
  const matching = submitted()
  const submit = vi.fn<Submit>(async () => ({ ok: true, data: { id: attemptId } }))
  const open = vi.fn<Open>()
    .mockResolvedValueOnce({ ok: true, data: wrongAttempt })
    .mockResolvedValueOnce({ ok: true, data: wrongAttempt })
    .mockResolvedValueOnce({ ok: true, data: matching })
  const { result } = renderSubmission({ open, submit })

  await act(async () => {
    await result.current.send(answers)
  })
  expect(result.current.phase).toEqual({
    kind: 'uncertain',
    reason: 'unconfirmed',
    read: 'mismatch',
    expectedAttemptId: attemptId,
  })

  await act(async () => {
    await result.current.retryRead()
  })
  expect(result.current.phase).toEqual({
    kind: 'uncertain',
    reason: 'unconfirmed',
    read: 'mismatch',
    expectedAttemptId: attemptId,
  })
  expect(open).toHaveBeenCalledTimes(2)

  await act(async () => {
    await result.current.retryRead()
  })
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot: matching })
  expect(open).toHaveBeenCalledTimes(3)
  expect(submit).toHaveBeenCalledTimes(1)
})

it('returns to editable only after a definitive invalid rejection and sends a corrected answer deliberately', async () => {
  const snapshot = submitted()
  const submit = vi.fn<Submit>()
    .mockResolvedValueOnce({ ok: false, reason: 'invalid' })
    .mockResolvedValueOnce({ ok: true, data: { id: attemptId } })
  const open = vi.fn<Open>(async () => ({ ok: true, data: snapshot }))
  const { result } = renderSubmission({ open, submit })

  await act(async () => {
    await result.current.send(answers)
  })

  expect(result.current.phase).toEqual({ kind: 'rejected', reason: 'invalid' })
  expect(result.current.editable).toBe(true)
  expect(result.current.locked).toBe(false)
  expect(result.current.canRetryRead).toBe(false)
  expect(open).not.toHaveBeenCalled()
  expect(submit).toHaveBeenCalledTimes(1)

  const corrected: readonly VersionedInspectionAnswerInput[] = [
    { question_id: questionId, option_id: optionId, observation: 'Corregido' },
  ]
  await act(async () => {
    await result.current.send(corrected)
  })

  expect(submit).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenNthCalledWith(2, { assignmentId, answers: corrected })
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
})

it.each(['stale', 'unauthorized', 'wrong-lane', 'unsupported'] as const)(
  'locks and tags a definitive %s rejection without read-back or retry',
  async (reason) => {
    const submit = vi.fn<Submit>(async () => ({ ok: false, reason }))
    const open = vi.fn<Open>()
    const { result } = renderSubmission({ open, submit })

    await act(async () => {
      await result.current.send(answers)
    })

    expect(result.current.phase).toEqual({ kind: 'rejected', reason })
    expect(result.current.editable).toBe(false)
    expect(result.current.locked).toBe(true)
    expect(result.current.canRetryRead).toBe(false)
    expect(open).not.toHaveBeenCalled()

    await act(async () => {
      await result.current.send(answers)
      await result.current.retryRead()
    })
    expect(submit).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  },
)

it('ignores a late submit result after the session or source key changes', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const open = vi.fn<Open>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const client = { open, submit }
  const { result, rerender } = renderSubmission(client)

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })
  expect(result.current.phase).toEqual({ kind: 'sending' })

  rerender({ scopeKey: 'user-1:session-2:assignments', assignment: unsent(), client })
  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(result.current.editable).toBe(true)

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
    await settling
  })

  expect(open).not.toHaveBeenCalled()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toEqual({ kind: 'editing' })
})

it('ignores a late read-back after the client changes and lets the new client send', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const oldRead = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const oldSubmit = vi.fn<Submit>(() => sent.promise)
  const oldOpen = vi.fn<Open>(() => oldRead.promise)
  const oldClient = { open: oldOpen, submit: oldSubmit }
  const newSnapshot = submitted({ attemptId: otherAttemptId })
  const newSubmit = vi.fn<Submit>(async () => ({ ok: true, data: { id: otherAttemptId } }))
  const newOpen = vi.fn<Open>(async () => ({ ok: true, data: newSnapshot }))
  const newClient = { open: newOpen, submit: newSubmit }
  const { result, rerender } = renderSubmission(oldClient)

  let oldSettling = Promise.resolve()
  act(() => {
    oldSettling = result.current.send(answers)
  })
  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
  })
  expect(oldOpen).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(result.current.phase).toEqual({ kind: 'checking' })

  rerender({ scopeKey, assignment: unsent(), client: newClient })
  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(result.current.editable).toBe(true)

  await act(async () => {
    oldRead.resolve({ ok: true, data: submitted() })
    await oldSettling
  })
  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(oldOpen).toHaveBeenCalledTimes(1)
  expect(newOpen).not.toHaveBeenCalled()

  await act(async () => {
    await result.current.send(answers)
  })
  expect(newSubmit).toHaveBeenCalledExactlyOnceWith({ assignmentId, answers })
  expect(newOpen).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot: newSnapshot })
  expect(oldSubmit).toHaveBeenCalledTimes(1)
})

it.each([
  ['another assignment', unsent({ id: otherAssignmentId })],
  ['another pinned version', unsent({ version: 3 })],
  ['another template version', unsent({ templateVersionId: otherTemplateVersionId })],
] as const)('ignores a late response once the assignment changes to %s', async (_label, changed) => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const open = vi.fn<Open>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const client = { open, submit }
  const { result, rerender } = renderSubmission(client)

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })

  rerender({ scopeKey, assignment: changed, client })
  expect(result.current.phase).toEqual({ kind: 'editing' })

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
    await settling
  })

  expect(open).not.toHaveBeenCalled()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(result.current.phase).toEqual({ kind: 'editing' })
})

it('keeps an in-flight send when the same pinned assignment is passed as a fresh object', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const read = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const open = vi.fn<Open>(() => read.promise)
  const client = { open, submit }
  const snapshot = submitted()
  const { result, rerender } = renderSubmission(client)

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })
  expect(result.current.phase).toEqual({ kind: 'sending' })

  rerender({ scopeKey, assignment: unsent(), client })
  expect(result.current.phase).toEqual({ kind: 'sending' })

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
  })
  expect(result.current.phase).toEqual({ kind: 'checking' })

  await act(async () => {
    read.resolve({ ok: true, data: snapshot })
    await settling
  })
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
})

it('does not expose an old confirmed snapshot after the scope, client, or assignment changes', async () => {
  const snapshot = submitted()
  const open = vi.fn<Open>(async () => ({ ok: true, data: snapshot }))
  const submit = vi.fn<Submit>(async () => ({ ok: true, data: { id: attemptId } }))
  const client = { open, submit }
  const { result, rerender } = renderSubmission(client)

  await act(async () => {
    await result.current.send(answers)
  })
  expect(result.current.phase).toEqual({ kind: 'confirmed', snapshot })

  rerender({ scopeKey: 'user-1:session-2:assignments', assignment: unsent(), client })
  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(result.current.editable).toBe(true)

  const otherClient = { open: vi.fn<Open>(), submit: vi.fn<Submit>() }
  rerender({ scopeKey, assignment: unsent(), client: otherClient })
  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(result.current.editable).toBe(true)

  rerender({
    scopeKey,
    assignment: unsent({ version: 3, templateVersionId: otherTemplateVersionId }),
    client,
  })
  expect(result.current.phase).toEqual({ kind: 'editing' })
})

it('returns the pending assignment phase on the first commit after closing a confirmed snapshot', () => {
  const snapshot = submitted()
  const client = { open: vi.fn<Open>(), submit: vi.fn<Submit>() }
  const commits: Array<{ assignmentId: string; phase: VersionedInspectionSubmissionPhase }> = []
  const initial: Props = { scopeKey, assignment: snapshot, client }
  const { result, rerender } = renderHook(
    (props: Props) => {
      const controller = useVersionedInspectionSubmission(props)
      useLayoutEffect(() => {
        commits.push({ assignmentId: props.assignment.id, phase: controller.phase })
        // A consumer effect keyed only by assignment id must see the current phase now.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [props.assignment.id])
      return controller
    },
    { initialProps: initial },
  )

  expect(commits).toEqual([{ assignmentId, phase: { kind: 'confirmed', snapshot } }])
  commits.length = 0

  rerender({
    scopeKey,
    assignment: unsent({ id: otherAssignmentId, templateVersionId: otherTemplateVersionId }),
    client,
  })

  expect(commits).toEqual([{ assignmentId: otherAssignmentId, phase: { kind: 'editing' } }])
  expect(result.current.phase).toEqual({ kind: 'editing' })
  expect(result.current.editable).toBe(true)
})

it('starts no read-back for a send that settles after unmount', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const open = vi.fn<Open>()
  const { result, unmount } = renderSubmission({ open, submit })

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })
  expect(result.current.phase).toEqual({ kind: 'sending' })

  unmount()
  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
    await settling
  })

  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
  expect(result.current.phase).toEqual({ kind: 'sending' })
})

it('ignores a late read-back and does not expose a confirmation after unmount', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const read = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const submit = vi.fn<Submit>(() => sent.promise)
  const open = vi.fn<Open>(() => read.promise)
  const { result, unmount } = renderSubmission({ open, submit })

  let settling = Promise.resolve()
  act(() => {
    settling = result.current.send(answers)
  })
  await act(async () => {
    sent.resolve({ ok: false, reason: 'unconfirmed' })
  })
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(result.current.phase).toEqual({ kind: 'checking' })

  unmount()
  await act(async () => {
    read.resolve({ ok: true, data: submitted() })
    await settling
  })

  expect(result.current.phase).toEqual({ kind: 'checking' })
  expect(result.current.editable).toBe(false)
  expect(open).toHaveBeenCalledTimes(1)
  expect(submit).toHaveBeenCalledTimes(1)
})
