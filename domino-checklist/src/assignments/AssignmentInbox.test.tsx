import { createClient } from '@supabase/supabase-js'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { InspectionsClient, OpenedInspection } from '../inspections/inspectionsClient'
import { createAssignmentsClient, type AssignmentsClient, type WorkerAssignment } from './assignmentsClient'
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

const openedDocument: OpenedInspection = {
  ...verified,
  templateVersionId: 'c1111111-1111-4111-8111-111111111111',
  items: ['Extintor', 'Señalización'],
  attemptId: 'd2222222-2222-4222-8222-222222222222',
  // A local wall clock, serialized as the instant the backend stores.
  submittedAt: new Date(2026, 11, 12, 10, 11).toISOString(),
}

it('reads the pending inspection RPC as its only feed and opens the exact row it was asked for', async () => {
  const listMine = vi.fn(async () => loaded())
  const listPending = vi.fn<InboxInspectionsClient['listPending']>(async () => loaded([verified]))
  const open = vi.fn(async () => ({ ok: true as const, data: openedDocument }))
  render(<AssignmentInbox client={{ listMine }} inspections={{ listPending, open }} now={() => today} />)

  const row = (await screen.findAllByRole('listitem'))[0]
  const inboxHeading = screen.getByRole('heading', { name: 'Mi bandeja' })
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
  expect(inboxHeading).toBeInTheDocument()
  expect(inboxHeading).not.toBeVisible()
  expect(screen.queryByRole('button', { name: 'Abrir Montacargas' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
  expect(screen.getByRole('heading', { name: 'Mi bandeja' })).toBe(inboxHeading)
  expect(inboxHeading).toBeVisible()
  expect(screen.getByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
  expect(listPending).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledTimes(1)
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
