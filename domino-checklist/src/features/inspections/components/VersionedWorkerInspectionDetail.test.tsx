import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { VersionedAuditResult, VersionedStoredAnswer } from '../api/versionedInspectionSnapshot'
import type {
  VersionedInspectionQuestion,
  VersionedInspectionsResult,
  VersionedOpenedInspection,
  VersionedOpenedInspectionV2,
  VersionedSubmittedInspection,
} from '../api/versionedInspectionsClient'
import type { VersionedInspectionSubmissionClient } from '../hooks/useVersionedInspectionSubmission'
import { VersionedWorkerInspectionDetail } from './VersionedWorkerInspectionDetail'

const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const otherAssignmentId = 'b7c8d9e0-1111-4222-8333-444455556666'
const templateVersionId = 'c1111111-1111-4111-8111-111111111111'
const attemptId = 'd2222222-2222-4222-8222-222222222222'
const submittedAt = new Date(2026, 11, 12, 10, 11).toISOString()
const TIME = '12/12/2026 10:11'
const scopeKey = 'user-1:session-1:assignment-1'

const Q1 = '11111111-1111-4111-8111-111111111111'
const Q2 = '22222222-2222-4222-8222-222222222222'
const O1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const O2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const O3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const O4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const O5 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

const NOT_SENT = 'Aún no se ha enviado.'
const SENDING = 'Enviando inspección…'
const CHECKING = 'Comprobando si el envío quedó registrado…'
const UNCONFIRMED = 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.'
const INVALID = 'El servidor rechazó el envío. Corrige las respuestas y vuelve a intentar.'

const questions: readonly VersionedInspectionQuestion[] = [
  {
    id: Q1,
    prompt: 'Extintor',
    options: [
      { id: O1, label: 'Conforme', outcome: 'favorable' },
      { id: O2, label: 'No conforme', outcome: 'unfavorable' },
      { id: O3, label: 'No aplica', outcome: 'not_applicable' },
    ],
  },
  {
    id: Q2,
    prompt: 'Señalización',
    options: [
      { id: O4, label: 'Aplica', outcome: 'informative' },
      { id: O5, label: 'No aplica', outcome: 'not_applicable' },
    ],
  },
]

const storedAnswers: readonly VersionedStoredAnswer[] = [
  {
    question_id: Q1,
    option_id: O1,
    prompt: 'Extintor',
    label: 'Conforme',
    outcome: 'favorable',
    credit: 'full',
    weight: 10,
    observation: null,
  },
  {
    question_id: Q2,
    option_id: O2,
    prompt: 'Señalización',
    label: 'No conforme',
    outcome: 'unfavorable',
    credit: 'zero',
    weight: 5,
    observation: 'Falta señalización',
  },
]

const auditResult: VersionedAuditResult = {
  earned_points: 10,
  max_points: 15,
  passing_percent: 80,
  percentage: 66.66666666666667,
  verdict: 'failed',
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

type Submit = VersionedInspectionSubmissionClient['submit']
type Open = VersionedInspectionSubmissionClient['open']

type DetailProps = {
  readonly scopeKey: string
  readonly assignment: VersionedOpenedInspectionV2
  readonly client: VersionedInspectionSubmissionClient
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function syntheticClient() {
  const open = vi.fn<Open>()
  const submit = vi.fn<Submit>()
  return { client: { open, submit }, open, submit }
}

function detail(
  client: VersionedInspectionSubmissionClient,
  overrides: Partial<Omit<DetailProps, 'client'>> = {},
) {
  return (
    <VersionedWorkerInspectionDetail
      scopeKey={overrides.scopeKey ?? scopeKey}
      assignment={overrides.assignment ?? unsent()}
      client={client}
    />
  )
}

function renderDetail(
  client: VersionedInspectionSubmissionClient,
  overrides: Partial<Omit<DetailProps, 'client'>> = {},
) {
  return { ...render(detail(client, overrides)), user: userEvent.setup() }
}

const answerGroup = (name: string) => screen.getByRole('radiogroup', { name })
const sendButton = () => screen.getByRole('button', { name: 'Enviar inspección' })
const checkButton = () => screen.getByRole('button', { name: 'Comprobar envío' })
const observationOf = (prompt: string) => screen.getByLabelText(`Observación de ${prompt}`)

async function choose(user: ReturnType<typeof userEvent.setup>, prompt: string, label: string) {
  await user.click(within(answerGroup(prompt)).getByRole('radio', { name: label }))
}

async function answerAll(user: ReturnType<typeof userEvent.setup>) {
  await choose(user, 'Extintor', 'Conforme')
  await choose(user, 'Señalización', 'Aplica')
}

it('preserves local fields for the same client but clears drafts and errors on client replacement', () => {
  const first = syntheticClient()
  const second = syntheticClient()
  const { rerender } = render(detail(first.client))
  const selected = () => within(answerGroup('Extintor')).getByRole('radio', { name: 'Conforme' })

  fireEvent.click(selected())
  fireEvent.change(observationOf('Extintor'), { target: { value: 'Borrador local' } })
  fireEvent.click(sendButton())
  expect(screen.getByText('Elige una opción.')).toBeInTheDocument()

  rerender(detail(first.client))
  expect(selected()).toBeChecked()
  expect(observationOf('Extintor')).toHaveValue('Borrador local')
  expect(screen.getByText('Elige una opción.')).toBeInTheDocument()

  rerender(detail(second.client))
  expect(selected()).not.toBeChecked()
  expect(observationOf('Extintor')).toHaveValue('')
  expect(screen.queryByText('Elige una opción.')).not.toBeInTheDocument()
  for (const { open, submit } of [first, second]) {
    expect(open).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  }
})

function auditValue(label: string) {
  const audit = screen.getByRole('region', { name: 'Auditoría' })
  return within(audit).getByText(label, { selector: 'dt' }).nextElementSibling
}

it('shows pinned title, metadata and opened questions without scoring or API calls', () => {
  const { client, open, submit } = syntheticClient()
  render(detail(client))

  expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByText('Vehículos · v2 · Vence el 2026-12-12')).toBeInTheDocument()
  expect(within(answerGroup('Extintor')).getAllByRole('radio').map((radio) => radio.closest('label')?.textContent))
    .toEqual(['Conforme', 'No conforme', 'No aplica'])
  expect(within(answerGroup('Señalización')).getAllByRole('radio').map((radio) => radio.closest('label')?.textContent))
    .toEqual(['Aplica', 'No aplica'])
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Auditoría' })).not.toBeInTheDocument()
  expect(screen.queryByText(/puntaje|porcentaje|auditoría|aprobación/i)).not.toBeInTheDocument()
  expect(open).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
})

it('keeps one locked form while sending and shows a confirmed snapshot only after matching read-back', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const read = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const { client, open, submit } = syntheticClient()
  submit.mockImplementation(() => sent.promise)
  open.mockImplementation(() => read.promise)
  const { user } = renderDetail(client)

  await answerAll(user)
  const form = sendButton().closest('form') as HTMLFormElement
  act(() => {
    fireEvent.submit(form)
    fireEvent.submit(form)
  })

  expect(submit).toHaveBeenCalledExactlyOnceWith({
    assignmentId,
    answers: [
      { question_id: Q1, option_id: O1, observation: null },
      { question_id: Q2, option_id: O4, observation: null },
    ],
  })
  expect(screen.getByRole('status')).toHaveTextContent(SENDING)
  expect(sendButton()).toBeDisabled()
  expect(observationOf('Extintor')).toBeDisabled()
  expect(document.querySelectorAll('form')).toHaveLength(1)
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByText(/puntaje|porcentaje|auditoría|aprobación/i)).not.toBeInTheDocument()
  expect(open).not.toHaveBeenCalled()

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
  })
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(screen.getByRole('status')).toHaveTextContent(CHECKING)
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByText(/puntaje|porcentaje|auditoría|aprobación/i)).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)

  const snapshot = submitted()
  await act(async () => {
    read.resolve({ ok: true, data: snapshot })
  })
  expect(screen.getByRole('alert')).toHaveTextContent(`Enviada el ${TIME}`)
  expect(screen.getByText(TIME).tagName).toBe('TIME')
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(document.querySelector('form')).toBeNull()
  const result = screen.getByRole('region', { name: 'Resultado de la inspección' })
  expect(within(result).getByText('Extintor')).toBeInTheDocument()
  expect(within(result).getByText('Conforme')).toBeInTheDocument()
  expect(within(result).getByText('Señalización')).toBeInTheDocument()
  expect(within(result).getByText('No conforme')).toBeInTheDocument()
  expect(within(result).getByText('Observación registrada')).toBeInTheDocument()
  expect(within(result).getByText('Falta señalización')).toBeInTheDocument()
  expect(auditValue('Puntaje')).toHaveTextContent(/^10\s*\/\s*15$/)
  expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^80\s*%$/)
  expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^66,67\s*%$/)
  expect(auditValue('Resultado')).toHaveTextContent(/^No aprobado$/)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
})

it('keeps an ambiguous send uncertain and retries only the read until the matching snapshot confirms', async () => {
  const retry = deferred<VersionedInspectionsResult<VersionedOpenedInspection>>()
  const { client, open, submit } = syntheticClient()
  submit.mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
  open
    .mockResolvedValueOnce({ ok: true, data: unsent() })
    .mockImplementationOnce(() => retry.promise)
    .mockResolvedValueOnce({ ok: true, data: submitted() })
  const { user } = renderDetail(client)

  await answerAll(user)
  await user.click(sendButton())
  expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(checkButton()).toBeEnabled()
  expect(document.querySelectorAll('form')).toHaveLength(1)
  expect(sendButton()).toBeDisabled()
  expect(observationOf('Extintor')).toBeDisabled()
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()

  act(() => {
    fireEvent.submit(screen.getByRole('button', { name: 'Enviar inspección' }).closest('form') as HTMLFormElement)
  })
  expect(submit).toHaveBeenCalledTimes(1)

  await user.click(checkButton())
  expect(open).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('status')).toHaveTextContent(CHECKING)
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)

  await act(async () => {
    retry.resolve({ ok: true, data: submitted({ version: 3 }) })
  })
  expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
  expect(checkButton()).toBeEnabled()
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)

  await user.click(checkButton())
  expect(await screen.findByText(TIME)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(`Enviada el ${TIME}`)
  expect(screen.getByRole('region', { name: 'Resultado de la inspección' })).toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(3)
})

it('keeps a thrown send ambiguous after a failed read and still retries only the read', async () => {
  const { client, open, submit } = syntheticClient()
  submit.mockRejectedValue(new Error('private submit detail'))
  open.mockResolvedValueOnce({ ok: false, reason: 'unauthorized' })
  open.mockResolvedValueOnce({ ok: true, data: submitted() })
  const { user } = renderDetail(client)

  await answerAll(user)
  await user.click(sendButton())
  expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
  expect(screen.queryByText(/private submit detail/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(checkButton()).toBeEnabled()
  expect(sendButton()).toBeDisabled()

  await user.click(checkButton())
  expect(await screen.findByText(TIME)).toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(2)
})

it('keeps active answers after a definitive invalid rejection and resubmits only on an explicit action', async () => {
  const { client, open, submit } = syntheticClient()
  submit
    .mockResolvedValueOnce({ ok: false, reason: 'invalid' })
    .mockResolvedValueOnce({ ok: true, data: { id: attemptId } })
  open.mockResolvedValue({ ok: true, data: submitted() })
  const { user } = renderDetail(client)

  await choose(user, 'Extintor', 'No conforme')
  await user.type(observationOf('Extintor'), 'Falta presión')
  await choose(user, 'Señalización', 'Aplica')
  await user.click(sendButton())

  expect(await screen.findByText(INVALID)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(INVALID)
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    assignmentId,
    answers: [
      { question_id: Q1, option_id: O2, observation: 'Falta presión' },
      { question_id: Q2, option_id: O4, observation: null },
    ],
  })
  expect(open).not.toHaveBeenCalled()
  expect(within(answerGroup('Extintor')).getByRole('radio', { name: 'No conforme' })).toBeChecked()
  expect(observationOf('Extintor')).toHaveValue('Falta presión')
  expect(observationOf('Extintor')).toBeEnabled()
  expect(sendButton()).toBeEnabled()
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Auditoría' })).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)

  await user.clear(observationOf('Extintor'))
  await user.type(observationOf('Extintor'), 'Falta presión y seguro')
  await user.click(sendButton())

  expect(await screen.findByText(TIME)).toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(2)
  expect(submit).toHaveBeenLastCalledWith({
    assignmentId,
    answers: [
      { question_id: Q1, option_id: O2, observation: 'Falta presión y seguro' },
      { question_id: Q2, option_id: O4, observation: null },
    ],
  })
  expect(open).toHaveBeenCalledExactlyOnceWith(assignmentId)
  expect(screen.getByRole('alert')).toHaveTextContent(`Enviada el ${TIME}`)
})

it.each([
  ['stale', 'Esta asignación ya no está disponible. Vuelve a la bandeja para actualizarla.'],
  ['unauthorized', 'No tienes permiso para enviar esta inspección. Verifica tu cuenta o pide ayuda a tu administrador.'],
  ['wrong-lane', 'Esta inspección no pertenece al formato configurable y no puede enviarse desde esta vista.'],
  ['unsupported', 'No pudimos mostrar esta inspección porque sus datos guardados no son compatibles.'],
] as const)('locks safely after a definitive %s rejection without retry, form or result', async (reason, message) => {
  const { client, open, submit } = syntheticClient()
  submit.mockResolvedValueOnce({ ok: false, reason })
  const { user } = renderDetail(client)

  await answerAll(user)
  await user.click(sendButton())

  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Auditoría' })).not.toBeInTheDocument()
  expect(screen.queryByText(/puntaje|porcentaje|auditoría|aprobación/i)).not.toBeInTheDocument()
})

it('renders an existing submitted snapshot with its stored observation and audit and no controls or calls', () => {
  const { client, open, submit } = syntheticClient()
  render(detail(client, { assignment: submitted() }))

  expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByText('Vehículos · v2 · Vence el 2026-12-12')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(`Enviada el ${TIME}`)
  expect(screen.getByText(TIME).tagName).toBe('TIME')
  expect(screen.getByText(TIME)).toHaveAttribute('dateTime', submittedAt)
  const result = screen.getByRole('region', { name: 'Resultado de la inspección' })
  expect(within(result).getByText('Extintor')).toBeInTheDocument()
  expect(within(result).getByText('Conforme')).toBeInTheDocument()
  expect(within(result).getByText('Señalización')).toBeInTheDocument()
  expect(within(result).getByText('No conforme')).toBeInTheDocument()
  expect(within(result).getByText('Observación registrada')).toBeInTheDocument()
  expect(within(result).getByText('Falta señalización')).toBeInTheDocument()
  expect(auditValue('Puntaje')).toHaveTextContent(/^10\s*\/\s*15$/)
  expect(auditValue('Umbral de aprobación')).toHaveTextContent(/^80\s*%$/)
  expect(auditValue('Porcentaje obtenido')).toHaveTextContent(/^66,67\s*%$/)
  expect(auditValue('Resultado')).toHaveTextContent(/^No aprobado$/)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(document.querySelector('form')).toBeNull()
  expect(open).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
})

it('resets versioned draft fields when the required scope key changes', async () => {
  const { client, open, submit } = syntheticClient()
  const { user, rerender } = renderDetail(client)

  await choose(user, 'Extintor', 'Conforme')
  await user.type(observationOf('Extintor'), 'Borrador anterior')
  await choose(user, 'Señalización', 'Aplica')

  rerender(detail(client, { scopeKey: 'user-2:session-2:assignment-1' }))

  expect(within(answerGroup('Extintor')).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).checked))
    .toEqual([false, false, false])
  expect(within(answerGroup('Señalización')).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).checked))
    .toEqual([false, false])
  expect(observationOf('Extintor')).toHaveValue('')
  expect(observationOf('Señalización')).toHaveValue('')
  expect(open).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
})

it('resets draft fields and presents new pinned metadata when the assignment changes', async () => {
  const { client, submit } = syntheticClient()
  submit.mockResolvedValue({ ok: false, reason: 'invalid' })
  const { user, rerender } = renderDetail(client)

  await choose(user, 'Extintor', 'Conforme')
  await user.type(observationOf('Extintor'), 'Borrador anterior')

  const other = unsent({
    id: otherAssignmentId,
    title: 'Caldera',
    area: 'premises',
    version: 5,
    dueOn: '2027-01-30',
  })
  rerender(detail(client, { assignment: other }))

  expect(screen.getByRole('heading', { name: 'Caldera' })).toBeInTheDocument()
  expect(screen.getByText('Instalaciones · v5 · Vence el 2027-01-30')).toBeInTheDocument()
  expect(within(answerGroup('Extintor')).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).checked))
    .toEqual([false, false, false])
  expect(observationOf('Extintor')).toHaveValue('')

  await answerAll(user)
  await user.click(sendButton())
  expect(await screen.findByText(INVALID)).toBeInTheDocument()
  expect(submit).toHaveBeenCalledExactlyOnceWith({
    assignmentId: otherAssignmentId,
    answers: [
      { question_id: Q1, option_id: O1, observation: null },
      { question_id: Q2, option_id: O4, observation: null },
    ],
  })
})

it('hides a confirmed snapshot after the scope key changes without another request', async () => {
  const { client, open, submit } = syntheticClient()
  submit.mockResolvedValueOnce({ ok: true, data: { id: attemptId } })
  open.mockResolvedValueOnce({ ok: true, data: submitted() })
  const { user, rerender } = renderDetail(client)

  await answerAll(user)
  await user.click(sendButton())
  expect(await screen.findByText(TIME)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Resultado de la inspección' })).toBeInTheDocument()

  rerender(detail(client, { scopeKey: 'user-2:session-2:assignment-1' }))

  expect(screen.queryByRole('region', { name: 'Resultado de la inspección' })).not.toBeInTheDocument()
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(within(answerGroup('Extintor')).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).checked))
    .toEqual([false, false, false])
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
})

it('ignores a late send response after the scope key changes and keeps the new key clean', async () => {
  const sent = deferred<VersionedInspectionsResult<VersionedSubmittedInspection>>()
  const { client, open, submit } = syntheticClient()
  submit.mockImplementationOnce(() => sent.promise)
  const { user, rerender } = renderDetail(client)

  await answerAll(user)
  await user.click(sendButton())
  expect(screen.getByRole('status')).toHaveTextContent(SENDING)

  rerender(detail(client, { scopeKey: 'user-2:session-2:assignment-1' }))
  expect(within(answerGroup('Extintor')).getAllByRole('radio').map((radio) => (radio as HTMLInputElement).checked))
    .toEqual([false, false, false])
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)

  await act(async () => {
    sent.resolve({ ok: true, data: { id: attemptId } })
  })

  expect(open).not.toHaveBeenCalled()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(/Enviada/)).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(NOT_SENT)
  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeEnabled()
})
