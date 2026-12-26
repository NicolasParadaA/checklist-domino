import { createClient } from '@supabase/supabase-js'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { InspectionsClient, OpenedInspection } from '../../inspections'
import { createAssignmentsClient, type AssignmentsClient } from '../api/assignmentsClient'
import type { WorkerAssignment } from '../../../shared/kernel/workerAssignment'
import { AssignmentInbox, type InboxInspectionsClient } from './AssignmentInbox'

type ListMine = Pick<AssignmentsClient, 'listMine'>

// A local instant just after midnight on 29 March 2026: the calendar day is the
// same in every time zone and the deadline labels never depend on an offset.
const today = new Date(2026, 2, 29, 0, 30)

const rows: readonly WorkerAssignment[] = [
  { id: 'assignment-1', title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-03-28' },
  { id: 'assignment-2', title: 'Bodega', area: 'premises', version: 3, dueOn: '2026-03-29' },
  { id: 'assignment-3', title: 'Extintores', area: 'prevention', version: 1, dueOn: '2026-03-30' },
  { id: 'assignment-4', title: 'Racks', area: 'premises', version: 1, dueOn: '2026-03-31' },
]

const loaded = async (data: readonly WorkerAssignment[] = rows) => ({ ok: true as const, data })

function renderInbox(listMine: ListMine['listMine']) {
  return render(<AssignmentInbox client={{ listMine }} now={() => today} />)
}

it('presents each assignment as an accessible PREVEO card', async () => {
  renderInbox(vi.fn(loaded))

  const row = (await screen.findAllByRole('listitem'))[0]
  expect(within(row).getByRole('article', { name: 'Montacargas' })).toBeInTheDocument()
  expect(within(row).getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(within(row).getByText('Vencida')).toBeInTheDocument()
})

it('shows the pinned version and a local-calendar deadline label per assignment', async () => {
  renderInbox(vi.fn(loaded))

  expect(await screen.findByText('Montacargas')).toBeInTheDocument()
  const items = screen.getAllByRole('listitem')
  expect(items).toHaveLength(4)

  expect(items[0]).toHaveTextContent('Vehículos · v2 · Vence el 2026-03-28')
  expect(within(items[0]).getByText('Vencida')).toBeInTheDocument()
  expect(within(items[1]).getByText('Vence pronto')).toBeInTheDocument()
  expect(items[1]).toHaveTextContent('Instalaciones · v3 · Vence el 2026-03-29')
  expect(within(items[2]).getByText('Vence pronto')).toBeInTheDocument()
  expect(items[2]).toHaveTextContent('Prevención · v1 · Vence el 2026-03-30')
  expect(within(items[3]).getByText('Pendiente')).toBeInTheDocument()
})

it('keeps ordinary and extended PostgreSQL dates in the same inbox', async () => {
  const inboxRows = [
    { id: 'assignment-1', title: 'Histórica', area: 'prevention', version: 1, due_on: '0001-02-29 BC' },
    { id: 'assignment-2', title: 'Montacargas', area: 'vehicles', version: 2, due_on: '2026-03-28' },
    { id: 'assignment-3', title: 'Nave', area: 'premises', version: 1, due_on: '20266-12-31' },
  ]
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(inboxRows), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  }))
  const sdk = createClient('https://assignments.example.test', 'fake-key', {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  render(<AssignmentInbox client={createAssignmentsClient(sdk)} now={() => today} />)

  const items = await screen.findAllByRole('listitem')
  expect(items).toHaveLength(3)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(items[0]).toHaveTextContent('Prevención · v1 · Vence el 0001-02-29 BC')
  expect(within(items[0]).getByText('Vencida')).toBeInTheDocument()
  expect(items[1]).toHaveTextContent('Vehículos · v2 · Vence el 2026-03-28')
  expect(within(items[1]).getByText('Vencida')).toBeInTheDocument()
  expect(items[2]).toHaveTextContent('Instalaciones · v1 · Vence el 20266-12-31')
  expect(within(items[2]).getByText('Pendiente')).toBeInTheDocument()
})

it('announces the load before the first response arrives', async () => {
  const listMine = vi.fn<ListMine['listMine']>(() => new Promise(() => {}))
  renderInbox(listMine)

  expect(screen.getByRole('status')).toHaveTextContent('Cargando asignaciones…')
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
})

it('explains an empty inbox', async () => {
  renderInbox(vi.fn(async () => loaded([])))

  expect(await screen.findByText('No tienes asignaciones pendientes.')).toBeInTheDocument()
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
})

it('reports a failed load and reloads on refresh', async () => {
  const listMine = vi.fn<ListMine['listMine']>()
    .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
    .mockResolvedValueOnce(await loaded())
  renderInbox(listMine)

  expect(await screen.findByText('No pudimos cargar tus asignaciones. Inténtalo de nuevo.')).toBeInTheDocument()
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument()

  await userEvent.setup().click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
  expect(await screen.findByText('Montacargas')).toBeInTheDocument()
  expect(screen.queryByText('No pudimos cargar tus asignaciones. Inténtalo de nuevo.')).not.toBeInTheDocument()
  expect(listMine).toHaveBeenCalledTimes(2)
})

it('ignores a slower response from an earlier request', async () => {
  const finishes: Array<(result: Awaited<ReturnType<ListMine['listMine']>>) => void> = []
  const listMine = vi.fn<ListMine['listMine']>(
    () => new Promise((resolve) => { finishes.push(resolve) }),
  )
  renderInbox(listMine)

  await userEvent.setup().click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
  expect(finishes).toHaveLength(2)

  finishes[1](await loaded([{ id: 'new-1', title: 'Racks', area: 'premises', version: 4, dueOn: '2026-04-10' }]))
  expect(await screen.findByText('Racks')).toBeInTheDocument()

  finishes[0](await loaded())
  await Promise.resolve()
  expect(screen.getByText('Racks')).toBeInTheDocument()
  expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
})

// A row whose stored deadline is already past for the fixed `today` above.
const verified: WorkerAssignment = {
  id: 'assignment-1', title: 'Montacargas', area: 'vehicles', version: 2, dueOn: '2026-03-28',
}

const attemptId = 'd2222222-2222-4222-8222-222222222222'
const submitted = { ok: true, data: { id: attemptId } } as const

const openedDocument: OpenedInspection = {
  ...verified,
  templateVersionId: 'c1111111-1111-4111-8111-111111111111',
  items: ['Extintor', 'Señalización'],
  attemptId,
  // A local wall clock, serialized as the instant the backend stores.
  submittedAt: new Date(2026, 11, 12, 10, 11).toISOString(),
}

const unsentDocument: OpenedInspection = { ...openedDocument, attemptId: null, submittedAt: null }
type Submit = NonNullable<InboxInspectionsClient['submit']>

function answerButton(item: string, answer: string) {
  return within(screen.getByRole('radiogroup', { name: item })).getByRole('radio', { name: answer })
}

async function answerConforme(user: ReturnType<typeof userEvent.setup>) {
  await user.click(answerButton('Extintor', 'Conforme'))
  await user.click(answerButton('Señalización', 'Conforme'))
}

it('sends an overdue assignment once, reads back its time, and refreshes without closing the detail', async () => {
  const listMine = vi.fn(loaded)
  const listPending = vi.fn<InboxInspectionsClient['listPending']>()
    .mockResolvedValueOnce(await loaded([verified])).mockResolvedValueOnce(await loaded([rows[1]]))
  const open = vi.fn<InspectionsClient['open']>()
    .mockResolvedValueOnce({ ok: true, data: unsentDocument })
    .mockResolvedValueOnce({ ok: true, data: openedDocument })
  const submit = vi.fn<Submit>().mockResolvedValue(submitted)
  render(<AssignmentInbox client={{ listMine }} inspections={{ listPending, open, submit }} now={() => today} />)
  const user = userEvent.setup()

  const row = await screen.findByRole('listitem')
  expect(row).toHaveTextContent('Vehículos · v2 · Vence el 2026-03-28')
  expect(within(row).getByText('Vencida')).toBeInTheDocument()
  await user.click(within(row).getByRole('button', { name: 'Abrir Montacargas' }))
  expect(await screen.findByText('Aún no se ha enviado.')).toBeInTheDocument()
  expect(submit).not.toHaveBeenCalled()
  expect(listPending).toHaveBeenCalledTimes(1)

  await user.click(answerButton('Señalización', 'No conforme'))
  await user.type(screen.getByLabelText('Observación de Señalización'), 'Falta señal')
  await user.click(answerButton('Extintor', 'Conforme'))
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(submit).toHaveBeenCalledExactlyOnceWith({ assignmentId: 'assignment-1', answers: [
    { result: 'conforme', observation: null }, { result: 'no_conforme', observation: 'Falta señal' },
  ] })
  expect(await screen.findByText('12/12/2026 10:11')).toHaveAttribute('dateTime', openedDocument.submittedAt)
  expect(screen.getByRole('alert')).toHaveTextContent('Enviada el 12/12/2026 10:11')
  expect(open.mock.calls).toEqual([['assignment-1'], ['assignment-1']])
  expect(listPending).toHaveBeenCalledTimes(2)
  expect(listMine).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Abrir Montacargas' })).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(listPending).toHaveBeenCalledTimes(2)
})

it('reads the pending inspection RPC as its only feed and opens the exact row it was asked for', async () => {
  const listMine = vi.fn(async () => loaded())
  const listPending = vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified]))
  const open = vi.fn(async () => ({ ok: true as const, data: openedDocument }))
  render(<AssignmentInbox client={{ listMine }} inspections={{ listPending, open }} now={() => today} />)

  const row = (await screen.findAllByRole('listitem'))[0]
  expect(row).toHaveTextContent('Vehículos · v2 · Vence el 2026-03-28')
  expect(within(row).getByText('Vencida')).toBeInTheDocument()
  expect(listMine).not.toHaveBeenCalled()
  expect(listPending).toHaveBeenCalledTimes(1)

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Abrir Montacargas' }))
  expect(open).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledWith('assignment-1')
  expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Enviada el 12/12/2026 10:11')
  expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Abrir Montacargas' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(screen.getByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
  expect(listPending).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
})

it('does not refresh or resend while the inspection outcome cannot be confirmed', async () => {
  const listMine = vi.fn(loaded)
  const listPending = vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified]))
  const open = vi.fn<InspectionsClient['open']>().mockResolvedValue({ ok: true, data: unsentDocument })
  const submit = vi.fn<Submit>().mockResolvedValue({ ok: false, reason: 'unconfirmed' })
  render(<AssignmentInbox client={{ listMine }} inspections={{ listPending, open, submit }} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(await screen.findByText(/no se reenviará solo/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
  expect(await screen.findByText(/no se reenviará solo/)).toBeInTheDocument()
  expect(open.mock.calls).toEqual([['assignment-1'], ['assignment-1'], ['assignment-1']])
  expect(submit).toHaveBeenCalledTimes(1)
  expect(listPending).toHaveBeenCalledTimes(1)
  expect(listMine).not.toHaveBeenCalled()
})

it('reopens an uncertain send in check-only mode until the stored attempt is read', async () => {
  const listPending = vi.fn<InboxInspectionsClient['listPending']>()
    .mockResolvedValueOnce(await loaded([verified])).mockResolvedValueOnce(await loaded([]))
  const open = vi.fn<InspectionsClient['open']>().mockResolvedValue({ ok: true, data: unsentDocument })
  const submit = vi.fn<Submit>().mockResolvedValue({ ok: false, reason: 'unconfirmed' })
  render(<AssignmentInbox client={{ listMine: vi.fn(loaded) }} inspections={{ listPending, open, submit }} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  await screen.findByRole('button', { name: 'Comprobar envío' })
  expect(submit).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(2)

  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  await user.click(screen.getByRole('button', { name: 'Abrir Montacargas' }))
  expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent(/no se reenviará solo/)
  const send = screen.getByRole('button', { name: 'Enviar inspección' })
  expect(send).toBeDisabled()
  send.click()
  expect(open).toHaveBeenCalledTimes(3)
  expect(submit).toHaveBeenCalledTimes(1)

  await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
  expect(screen.getByRole('alert')).toHaveTextContent(/no se reenviará solo/)
  expect(listPending).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(4)

  open.mockResolvedValueOnce({ ok: true, data: openedDocument })
  await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
  expect(await screen.findByText('12/12/2026 10:11')).toHaveAttribute('dateTime', openedDocument.submittedAt)
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(open.mock.calls).toEqual(Array.from({ length: 5 }, () => ['assignment-1']))
  expect(submit).toHaveBeenCalledTimes(1)
  expect(listPending).toHaveBeenCalledTimes(2)
})

it('blocks a reopened detail while its previous send is in flight, but releases a definite rejection', async () => {
  const listPending = vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified]))
  const open = vi.fn<InspectionsClient['open']>().mockResolvedValue({ ok: true, data: unsentDocument })
  let finish!: (result: Awaited<ReturnType<Submit>>) => void
  const submit = vi.fn<Submit>().mockResolvedValue({ ok: false, reason: 'invalid' })
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  render(<AssignmentInbox client={{ listMine: vi.fn(loaded) }} inspections={{ listPending, open, submit }} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')

  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  await user.click(screen.getByRole('button', { name: 'Abrir Montacargas' }))
  expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)

  await act(async () => { finish({ ok: false, reason: 'invalid' }) })
  expect(await screen.findByText('Aún no se ha enviado.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(await screen.findByText(/El servidor rechazó el envío/)).toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(2)
  expect(open.mock.calls).toEqual([['assignment-1'], ['assignment-1']])
  expect(listPending).toHaveBeenCalledTimes(1)
})

it('refreshes once when reopening finds the stored attempt before the original submit resolves', async () => {
  const listPending = vi.fn<InboxInspectionsClient['listPending']>()
    .mockResolvedValueOnce(await loaded([verified])).mockResolvedValueOnce(await loaded([]))
  const open = vi.fn<InspectionsClient['open']>()
    .mockResolvedValueOnce({ ok: true, data: unsentDocument })
    .mockResolvedValueOnce({ ok: true, data: openedDocument })
  let finish!: (result: Awaited<ReturnType<Submit>>) => void
  const submit = vi.fn<Submit>(() => new Promise((resolve) => { finish = resolve }))
  render(<AssignmentInbox client={{ listMine: vi.fn(loaded) }} inspections={{ listPending, open, submit }} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))

  expect(await screen.findByText('12/12/2026 10:11')).toHaveAttribute('dateTime', openedDocument.submittedAt)
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(listPending).toHaveBeenCalledTimes(2)
  await act(async () => { finish(submitted) })
  expect(open.mock.calls).toEqual([['assignment-1'], ['assignment-1']])
  expect(submit).toHaveBeenCalledTimes(1)
  expect(listPending).toHaveBeenCalledTimes(2)
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(await screen.findByText('No tienes asignaciones pendientes.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Abrir Montacargas' })).not.toBeInTheDocument()
})

it('keeps the same worker in check-only mode when the adapter changes during a send', async () => {
  const client = { listMine: vi.fn(loaded) }
  let finish!: (result: Awaited<ReturnType<Submit>>) => void
  const prior = {
    listPending: vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified])),
    open: vi.fn<InspectionsClient['open']>().mockResolvedValue({ ok: true, data: unsentDocument }),
    submit: vi.fn<Submit>(() => new Promise((resolve) => { finish = resolve })),
  }
  const next = {
    listPending: vi.fn<InboxInspectionsClient['listPending']>()
      .mockResolvedValueOnce(await loaded([verified])).mockResolvedValueOnce(await loaded([])),
    open: vi.fn<InspectionsClient['open']>()
      .mockResolvedValueOnce({ ok: true, data: unsentDocument })
      .mockResolvedValueOnce({ ok: true, data: openedDocument }),
    submit: vi.fn<Submit>(),
  }
  const { rerender } = render(<AssignmentInbox client={client} inspections={prior} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')
  rerender(<AssignmentInbox client={client} inspections={next} now={() => today} />)
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()

  await act(async () => { finish(submitted) })
  expect(prior.open).toHaveBeenCalledExactlyOnceWith('assignment-1')
  expect(prior.listPending).toHaveBeenCalledTimes(1)
  expect(next.listPending).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
  expect(await screen.findByText('12/12/2026 10:11')).toHaveAttribute('dateTime', openedDocument.submittedAt)
  expect(next.open.mock.calls).toEqual([['assignment-1'], ['assignment-1']])
  expect(prior.submit).toHaveBeenCalledTimes(1)
  expect(next.submit).not.toHaveBeenCalled()
  expect(next.listPending).toHaveBeenCalledTimes(2)
  expect(client.listMine).not.toHaveBeenCalled()
})

it('checks a previous send after the same worker switches to a read-only adapter', async () => {
  const client = { listMine: vi.fn(loaded) }
  let finish!: (result: Awaited<ReturnType<Submit>>) => void
  const prior = {
    listPending: vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified])),
    open: vi.fn<InspectionsClient['open']>().mockResolvedValue({ ok: true, data: unsentDocument }),
    submit: vi.fn<Submit>(() => new Promise((resolve) => { finish = resolve })),
  }
  const next = {
    listPending: vi.fn<InboxInspectionsClient['listPending']>()
      .mockResolvedValueOnce(await loaded([verified])).mockResolvedValueOnce(await loaded([])),
    open: vi.fn<InspectionsClient['open']>()
      .mockResolvedValueOnce({ ok: true, data: unsentDocument })
      .mockResolvedValueOnce({ ok: true, data: unsentDocument })
      .mockResolvedValueOnce({ ok: true, data: openedDocument }),
  }
  const { rerender } = render(<AssignmentInbox client={client} inspections={prior} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')

  rerender(<AssignmentInbox client={client} inspections={next} now={() => today} />)
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
  expect(screen.getByRole('alert')).toHaveTextContent(/no se reenviará solo/)
  expect(next.listPending).toHaveBeenCalledTimes(1)

  await act(async () => { finish(submitted) })
  expect(prior.open).toHaveBeenCalledExactlyOnceWith('assignment-1')
  expect(prior.listPending).toHaveBeenCalledTimes(1)
  expect(next.listPending).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
  expect(await screen.findByText('12/12/2026 10:11')).toHaveAttribute('dateTime', openedDocument.submittedAt)
  expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(next.open.mock.calls).toEqual([['assignment-1'], ['assignment-1'], ['assignment-1']])
  expect(prior.submit).toHaveBeenCalledTimes(1)
  expect(next.listPending).toHaveBeenCalledTimes(2)
  expect(client.listMine).not.toHaveBeenCalled()
})

it('keeps the confirmed detail when refreshing the pending feed rejects', async () => {
  const listMine = vi.fn(loaded)
  const listPending = vi.fn<InboxInspectionsClient['listPending']>()
    .mockResolvedValueOnce(await loaded([verified])).mockRejectedValueOnce(new Error('private feed error'))
  const open = vi.fn<InspectionsClient['open']>()
    .mockResolvedValueOnce({ ok: true, data: unsentDocument })
    .mockResolvedValueOnce({ ok: true, data: openedDocument })
  const submit = vi.fn<Submit>().mockResolvedValue(submitted)
  render(<AssignmentInbox client={{ listMine }} inspections={{ listPending, open, submit }} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

  expect(await screen.findByText('12/12/2026 10:11')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
  expect(listPending).toHaveBeenCalledTimes(2)
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(await screen.findByText('No pudimos cargar tus asignaciones. Inténtalo de nuevo.')).toBeInTheDocument()
  expect(screen.queryByText('private feed error')).not.toBeInTheDocument()
  expect(submit).toHaveBeenCalledTimes(1)
  expect(listMine).not.toHaveBeenCalled()
})

it('keeps the assignment read and no Abrir action when no inspection adapter is mounted', async () => {
  const listMine = vi.fn(async () => loaded())
  render(<AssignmentInbox client={{ listMine }} now={() => today} />)

  expect(await screen.findByText('Montacargas')).toBeInTheDocument()
  expect(listMine).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: /^Abrir / })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Volver a la bandeja' })).not.toBeInTheDocument()
})

it('shows a failed pending read without falling back and stays usable on refresh', async () => {
  const listMine = vi.fn(async () => loaded())
  const listPending = vi.fn<InboxInspectionsClient['listPending']>()
    .mockResolvedValueOnce({ ok: false, reason: 'unauthorized' })
    .mockResolvedValueOnce(await loaded([verified]))
  render(<AssignmentInbox client={{ listMine }} inspections={{ listPending, open: vi.fn() }} now={() => today} />)

  expect(await screen.findByText('No pudimos cargar tus asignaciones. Inténtalo de nuevo.')).toBeInTheDocument()
  expect(listMine).not.toHaveBeenCalled()

  await userEvent.setup().click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
  expect(await screen.findByText('Montacargas')).toBeInTheDocument()
  expect(listPending).toHaveBeenCalledTimes(2)
  expect(listMine).not.toHaveBeenCalled()
})

it('reports a failed open and keeps the inbox reachable', async () => {
  const open = vi.fn(async () => ({ ok: false as const, reason: 'stale' as const }))
  const listPending = vi.fn(async () => loaded([verified]))
  render(<AssignmentInbox client={{ listMine: vi.fn(async () => loaded()) }} inspections={{ listPending, open }} now={() => today} />)

  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  expect(await screen.findByText('No pudimos abrir este checklist. Inténtalo de nuevo.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(screen.getByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('does not refresh an abandoned detail after a replacement client takes over', async () => {
  const client = { listMine: vi.fn(loaded) }
  let finish!: (result: Awaited<ReturnType<Submit>>) => void
  const prior = {
    listPending: vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified])),
    open: vi.fn<InspectionsClient['open']>().mockResolvedValue({ ok: true, data: unsentDocument }),
    submit: vi.fn<Submit>(() => new Promise((resolve) => { finish = resolve })),
  }
  const next = {
    listPending: vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([rows[1]])),
    open: vi.fn<InspectionsClient['open']>(), submit: vi.fn<Submit>(),
  }
  const { rerender } = render(<AssignmentInbox client={client} inspections={prior} now={() => today} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  await answerConforme(user)
  await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
  expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')
  expect(prior.submit).toHaveBeenCalledTimes(1)

  rerender(<AssignmentInbox client={client} inspections={next} now={() => today} />)
  expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
  await act(async () => { finish(submitted) })
  expect(screen.queryByText('Enviada.')).not.toBeInTheDocument()
  expect(prior.open).toHaveBeenCalledExactlyOnceWith('assignment-1')
  expect(prior.listPending).toHaveBeenCalledTimes(1)
  expect(next.listPending).toHaveBeenCalledTimes(1)
  expect(next.open).not.toHaveBeenCalled()
  expect(next.submit).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Abrir Montacargas' })).not.toBeInTheDocument()
  expect(client.listMine).not.toHaveBeenCalled()
})

it('ignores an open that arrives after the worker went back', async () => {
  const finishes: Array<(result: Awaited<ReturnType<InspectionsClient['open']>>) => void> = []
  const open = vi.fn<InspectionsClient['open']>(() => new Promise((resolve) => { finishes.push(resolve) }))
  const listPending = vi.fn(async () => loaded([verified]))
  render(<AssignmentInbox client={{ listMine: vi.fn(async () => loaded()) }} inspections={{ listPending, open }} now={() => today} />)

  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
  expect(screen.getByRole('status')).toHaveTextContent('Abriendo checklist…')
  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  finishes[0]({ ok: true, data: openedDocument })
  await Promise.resolve()
  expect(screen.queryByText('Extintor')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
})

it('ignores a pending inspection response that finishes after a newer one', async () => {
  const finishes: Array<(result: Awaited<ReturnType<InboxInspectionsClient['listPending']>>) => void> = []
  const listPending = vi.fn<InboxInspectionsClient['listPending']>(() => new Promise((resolve) => { finishes.push(resolve) }))
  render(<AssignmentInbox client={{ listMine: vi.fn(async () => loaded()) }} inspections={{ listPending, open: vi.fn() }} now={() => today} />)

  await userEvent.setup().click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
  expect(finishes).toHaveLength(2)
  finishes[1](await loaded([{ ...verified, id: 'assignment-2', title: 'Bodega' }]))
  expect(await screen.findByText('Bodega')).toBeInTheDocument()

  finishes[0](await loaded([verified]))
  await Promise.resolve()
  expect(screen.getByText('Bodega')).toBeInTheDocument()
  expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
})
