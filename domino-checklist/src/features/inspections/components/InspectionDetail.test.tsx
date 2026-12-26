import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { InspectionDetail, type InspectionSubmission } from './InspectionDetail'
import type { InspectionsResult, OpenedInspection, SubmittedInspection } from '../api/inspectionsClient'

// A local wall clock, serialized as the instant the backend stores.
const submittedAt = new Date(2026, 11, 12, 10, 11).toISOString()
const TIME = '12/12/2026 10:11'
const attemptId = 'd2222222-2222-4222-8222-222222222222'
const otherAttemptId = 'e3333333-3333-4333-8333-333333333333'
const sent: OpenedInspection = {
  id: 'assignment-1', title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-03-28',
  templateVersionId: 'c1111111-1111-4111-8111-111111111111',
  items: ['  Extintor  ', 'Señalización'],
  attemptId, submittedAt,
}
const unsent: OpenedInspection = { ...sent, attemptId: null, submittedAt: null }

// The exact positional answers, in the pinned order of `items`.
const answers = [
  { result: 'conforme' as const, observation: null },
  { result: 'no_conforme' as const, observation: 'Falta una señal' },
]

const NOT_SENT = 'Aún no se ha enviado.'
const CONFIRMED = /^Enviada\.$/
const SENT_WITH_TIME = `Enviada el ${TIME}`
const UNCONFIRMED = 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.'
const INVALID = 'El servidor rechazó el envío. Corrige las respuestas y vuelve a intentar.'

type Submit = InspectionSubmission['submit']
type ReadAttempt = InspectionSubmission['readAttempt']

const accepted = () => vi.fn<Submit>(async () => ({ ok: true, data: { id: attemptId } }))
const rejected = (reason: 'invalid' | 'stale' | 'unauthorized' | 'already-submitted' | 'unconfirmed') =>
  vi.fn<Submit>(async () => ({ ok: false, reason }))
const readOf = (data: OpenedInspection) => vi.fn<ReadAttempt>(async () => ({ ok: true, data }))
const failedRead = () => vi.fn<ReadAttempt>(async () => ({ ok: false, reason: 'unconfirmed' }))
const rejectedRead = () => vi.fn<ReadAttempt>().mockRejectedValue(new Error('private read detail'))

function deferred<T>() {
  let settle!: (value: T) => void
  const promise = new Promise<T>((resolve) => { settle = resolve })
  return { promise, settle }
}

const sendButton = () => screen.getByRole('button', { name: 'Enviar inspección' })
const checkButton = () => screen.getByRole('button', { name: 'Comprobar envío' })

function renderDetail(submission: InspectionSubmission, onConfirmed = vi.fn()) {
  const user = userEvent.setup()
  const { rerender, unmount } = render(
    <InspectionDetail inspection={unsent} submission={submission} onConfirmed={onConfirmed} />,
  )
  return { user, onConfirmed, rerender, unmount }
}

async function answerAll(user: ReturnType<typeof userEvent.setup>) {
  // Answered out of order on purpose: the payload still follows the pinned items.
  await user.click(within(screen.getByRole('radiogroup', { name: 'Señalización' })).getByRole('radio', { name: 'No conforme' }))
  await user.type(screen.getByLabelText('Observación de Señalización'), 'Falta una señal')
  await user.click(within(screen.getByRole('radiogroup', { name: 'Extintor' })).getByRole('radio', { name: 'Conforme' }))
}

it('shows the exact pinned items in their frozen order, without answer or send controls', () => {
  render(<InspectionDetail inspection={unsent} />)

  expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByText('Vehículos · v2 · Vence el 2026-03-28')).toBeInTheDocument()
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    '  Extintor  ', 'Señalización',
  ])
  expect(screen.queryAllByRole('button')).toHaveLength(0)
  expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Funciones pendientes/)).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)
})

it('marks a confirmed attempt as Enviada with the stored send time', () => {
  const submission = { submit: vi.fn(), readAttempt: vi.fn() }
  render(<InspectionDetail inspection={sent} submission={submission} />)

  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(screen.getByText(TIME).tagName).toBe('TIME')
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  // A submitted attempt is never editable again, and nothing is read or sent twice.
  expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryAllByRole('button')).toHaveLength(0)
  expect(submission.submit).not.toHaveBeenCalled()
  expect(submission.readAttempt).not.toHaveBeenCalled()
})

it('offers the pinned answer form only when the detail can submit', () => {
  render(<InspectionDetail inspection={unsent} submission={{ submit: vi.fn(), readAttempt: vi.fn() }} />)

  expect(screen.getAllByRole('radiogroup')).toHaveLength(2)
  expect(sendButton()).toBeEnabled()
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)
})

it('confirms Enviada once, then adds the stored time of the matching read', async () => {
  const submit = accepted()
  const read = deferred<InspectionsResult<OpenedInspection>>()
  const { user, onConfirmed } = renderDetail({
    submit, readAttempt: vi.fn<ReadAttempt>(() => read.promise),
  })

  await answerAll(user)
  await user.click(sendButton())

  // The valid attempt id already confirms the send; no time and no failure are claimed.
  expect(submit).toHaveBeenCalledTimes(1)
  expect(submit).toHaveBeenCalledWith({ assignmentId: 'assignment-1', answers })
  expect(screen.getByRole('alert')).toHaveTextContent(CONFIRMED)
  expect(screen.queryByText(TIME)).not.toBeInTheDocument()
  expect(onConfirmed).toHaveBeenCalledTimes(1)

  await act(async () => { read.settle({ ok: true, data: sent }) })

  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  // The time completes the same confirmation: the worker is told once.
  expect(onConfirmed).toHaveBeenCalledTimes(1)
})

it.each([
  ['fails', () => failedRead()],
  ['returns another attempt', () => readOf({ ...sent, attemptId: otherAttemptId })],
  ['rejects', () => rejectedRead()],
] as const)('keeps the confirmed send without inventing a time when the read-back %s', async (_label, read) => {
  const submit = accepted()
  const { user, onConfirmed } = renderDetail({ submit, readAttempt: read() })

  await answerAll(user)
  await user.click(sendButton())

  expect(screen.getByRole('alert')).toHaveTextContent(CONFIRMED)
  expect(screen.queryByText(TIME)).not.toBeInTheDocument()
  // The read settled the doubt neither way, yet the POST is never repeated.
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(onConfirmed).toHaveBeenCalledTimes(1)
})

it('starts no read-back when the confirmation callback closes the view', async () => {
  const submit = accepted()
  const readAttempt = vi.fn<ReadAttempt>()
  const { user, onConfirmed, unmount } = renderDetail({ submit, readAttempt })
  // The caller closes the detail as soon as it learns that the send was confirmed.
  onConfirmed.mockImplementation(() => unmount())

  await answerAll(user)
  await user.click(sendButton())

  expect(submit).toHaveBeenCalledTimes(1)
  expect(onConfirmed).toHaveBeenCalledTimes(1)
  // Nothing waits for the closed view any more, so it must not read the assignment back.
  expect(readAttempt).not.toHaveBeenCalled()
})

it.each(['submit', 'read'] as const)('allows only another check after the %s promise rejects', async (failure) => {
  const submit = failure === 'submit'
    ? vi.fn<Submit>().mockRejectedValue(new Error('private submit detail'))
    : rejected('unconfirmed')
  const readAttempt = failure === 'read' ? rejectedRead() : failedRead()
  const { user, onConfirmed } = renderDetail({ submit, readAttempt })

  await answerAll(user)
  await user.click(sendButton())

  expect(submit).toHaveBeenCalledExactlyOnceWith({ assignmentId: 'assignment-1', answers })
  expect(readAttempt).toHaveBeenCalledExactlyOnceWith('assignment-1')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
  expect(screen.queryByText(/private (submit|read) detail/)).not.toBeInTheDocument()
  expect(sendButton()).toBeDisabled()
  expect(screen.getByLabelText('Observación de Señalización')).toBeDisabled()
  expect(checkButton()).toBeEnabled()
  expect(onConfirmed).not.toHaveBeenCalled()

  readAttempt.mockResolvedValueOnce({ ok: true, data: sent })
  await user.click(checkButton())

  expect(readAttempt).toHaveBeenNthCalledWith(2, 'assignment-1')
  expect(readAttempt).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(onConfirmed).toHaveBeenCalledExactlyOnceWith(sent)
})

it('starts one POST when the worker double-clicks Enviar', async () => {
  const submit = accepted()
  const { user } = renderDetail({ submit, readAttempt: failedRead() })

  await answerAll(user)
  const form = sendButton().closest('form') as HTMLFormElement
  // Both events run before the lock reaches the fields, exactly like a fast double click.
  act(() => {
    fireEvent.submit(form)
    fireEvent.submit(form)
  })

  expect(submit).toHaveBeenCalledTimes(1)
  // The lock is visible afterwards, so a later deliberate click still sends nothing.
  expect(sendButton()).toBeDisabled()
  fireEvent.click(sendButton())
  expect(submit).toHaveBeenCalledTimes(1)
})

it('settles a duplicate rejection with one read and no second POST', async () => {
  const submit = rejected('already-submitted')
  const { user, onConfirmed } = renderDetail({ submit, readAttempt: readOf(sent) })

  await answerAll(user)
  await user.click(sendButton())

  expect(await screen.findByText(TIME)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(submit).toHaveBeenCalledTimes(1)
  // Confirmed, so there is no longer a form to send from.
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(onConfirmed).toHaveBeenCalledTimes(1)
})

it('settles an unconfirmed send only through manual reads, never a second POST', async () => {
  const submit = rejected('unconfirmed')
  const readAttempt = failedRead()
  const { user, onConfirmed } = renderDetail({ submit, readAttempt })

  await answerAll(user)
  await user.click(sendButton())

  expect(submit).toHaveBeenCalledTimes(1)
  expect(readAttempt).toHaveBeenCalledTimes(1)
  expect(readAttempt).toHaveBeenCalledWith('assignment-1')
  expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
  expect(sendButton()).toBeDisabled()
  expect(screen.getByLabelText('Observación de Señalización')).toBeDisabled()
  expect(onConfirmed).not.toHaveBeenCalled()

  // A failed verify leaves the doubt open: the next step is another read, not a POST.
  readAttempt.mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
  await user.click(checkButton())
  expect(readAttempt).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
  expect(checkButton()).toBeEnabled()
  expect(screen.queryByText(TIME)).not.toBeInTheDocument()

  // The stored attempt settles it with its real time, and only then is it confirmed.
  readAttempt.mockResolvedValueOnce({ ok: true, data: sent })
  await user.click(checkButton())
  expect(readAttempt).toHaveBeenCalledTimes(3)
  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(onConfirmed).toHaveBeenCalledTimes(1)
})

it('keeps the draft after an invalid rejection and sends the corrected answers deliberately', async () => {
  const submit = vi.fn<Submit>()
    .mockResolvedValueOnce({ ok: false, reason: 'invalid' })
    .mockResolvedValueOnce({ ok: true, data: { id: attemptId } })
  const readAttempt = failedRead()
  const { user, onConfirmed } = renderDetail({ submit, readAttempt })

  await answerAll(user)
  await user.click(sendButton())

  expect(screen.getByRole('alert')).toHaveTextContent(INVALID)
  expect(screen.getByLabelText('Observación de Señalización')).toHaveValue('Falta una señal')
  expect(sendButton()).toBeEnabled()
  // A definite rejection is not retried behind the worker's back.
  expect(readAttempt).not.toHaveBeenCalled()
  expect(onConfirmed).not.toHaveBeenCalled()

  await user.clear(screen.getByLabelText('Observación de Señalización'))
  await user.type(screen.getByLabelText('Observación de Señalización'), 'Falta una señal lumínica')
  await user.click(sendButton())

  expect(submit).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenLastCalledWith({
    assignmentId: 'assignment-1',
    answers: [
      { result: 'conforme', observation: null },
      { result: 'no_conforme', observation: 'Falta una señal lumínica' },
    ],
  })
  expect(onConfirmed).toHaveBeenCalledTimes(1)
})

it.each([
  ['stale', 'Esta asignación ya no está disponible. Vuelve a la bandeja para actualizarla.'],
  ['unauthorized', 'No tienes permiso para enviar esta inspección. Verifica tu cuenta o pide ayuda a tu administrador.'],
] as const)('gates further attempts after a %s rejection until a fresh valid view', async (reason, message) => {
  const submit = rejected(reason)
  const readAttempt = vi.fn<ReadAttempt>()
  const { user, onConfirmed } = renderDetail({ submit, readAttempt })

  await answerAll(user)
  await user.click(sendButton())

  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(readAttempt).not.toHaveBeenCalled()
  expect(onConfirmed).not.toHaveBeenCalled()
  // Neither a retry nor a read of this view: only a fresh one may reopen the send.
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(sendButton()).toBeDisabled()
  expect(screen.getByLabelText('Observación de Señalización')).toBeDisabled()
})

it('ignores a late send result once another assignment is shown', async () => {
  const send = deferred<InspectionsResult<SubmittedInspection>>()
  const submit = vi.fn<Submit>(() => send.promise)
  const readAttempt = vi.fn<ReadAttempt>()
  const { user, onConfirmed, rerender } = renderDetail({ submit, readAttempt })

  await answerAll(user)
  await user.click(sendButton())
  expect(submit).toHaveBeenCalledWith({ assignmentId: 'assignment-1', answers })

  const other: OpenedInspection = { ...unsent, id: 'assignment-2' }
  rerender(<InspectionDetail inspection={other} submission={{ submit, readAttempt }} onConfirmed={onConfirmed} />)
  await act(async () => { send.settle({ ok: true, data: { id: attemptId } }) })

  // Another assignment's record may not confirm or fill this detail.
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)
  expect(readAttempt).not.toHaveBeenCalled()
  expect(onConfirmed).not.toHaveBeenCalled()
  // The replaced detail also starts from its own empty draft.
  expect(within(screen.getByRole('radiogroup', { name: 'Extintor' })).getAllByRole('radio')
    .map((radio) => (radio as HTMLInputElement).checked)).toEqual([false, false])
})

it('ignores a late read result once the detail is unmounted', async () => {
  const read = deferred<InspectionsResult<OpenedInspection>>()
  const submit = rejected('unconfirmed')
  const readAttempt = vi.fn<ReadAttempt>(() => read.promise)
  const { user, onConfirmed, unmount } = renderDetail({ submit, readAttempt })

  await answerAll(user)
  await user.click(sendButton())
  expect(screen.getByRole('status')).toHaveTextContent('Comprobando si el envío quedó registrado…')
  expect(onConfirmed).not.toHaveBeenCalled()

  unmount()
  await act(async () => { read.settle({ ok: true, data: sent }) })

  expect(submit).toHaveBeenCalledTimes(1)
  expect(readAttempt).toHaveBeenCalledExactlyOnceWith('assignment-1')
  expect(onConfirmed).not.toHaveBeenCalled()
})

it('updates the read-only status after a fresh read of the same assignment', () => {
  const { rerender } = render(<InspectionDetail inspection={unsent} />)
  expect(screen.getByRole('alert').textContent).toBe(NOT_SENT)
  rerender(<InspectionDetail inspection={sent} />)
  expect(screen.getByRole('alert').textContent).toBe(SENT_WITH_TIME)
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('keeps a writable detail confirmed after a fresh stored attempt and a later stale snapshot', () => {
  const submission = { submit: vi.fn<Submit>(), readAttempt: vi.fn<ReadAttempt>() }
  const { rerender, onConfirmed } = renderDetail(submission)
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)
  expect(sendButton()).toBeEnabled()

  rerender(<InspectionDetail inspection={sent} submission={submission} onConfirmed={onConfirmed} />)
  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()

  rerender(<InspectionDetail inspection={unsent} submission={submission} onConfirmed={onConfirmed} />)
  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(submission.submit).not.toHaveBeenCalled()
  expect(submission.readAttempt).not.toHaveBeenCalled()
  expect(onConfirmed).not.toHaveBeenCalled()
})

it('does not emit a late local confirmation after a same-assignment stored snapshot takes over', async () => {
  const read = deferred<InspectionsResult<OpenedInspection>>()
  const submission = {
    submit: rejected('unconfirmed'),
    readAttempt: vi.fn<ReadAttempt>(() => read.promise),
  }
  const { user, onConfirmed, rerender } = renderDetail(submission)
  await answerAll(user)
  await user.click(sendButton())
  expect(screen.getByRole('status')).toHaveTextContent('Comprobando si el envío quedó registrado…')
  expect(onConfirmed).not.toHaveBeenCalled()

  rerender(<InspectionDetail inspection={sent} submission={submission} onConfirmed={onConfirmed} />)
  rerender(<InspectionDetail inspection={unsent} submission={submission} onConfirmed={onConfirmed} />)
  await act(async () => { read.settle({ ok: true, data: sent }) })

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(SENT_WITH_TIME)
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(submission.submit).toHaveBeenCalledTimes(1)
  expect(submission.readAttempt).toHaveBeenCalledExactlyOnceWith('assignment-1')
  expect(onConfirmed).not.toHaveBeenCalled()
})
