import { createClient } from '@supabase/supabase-js'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { createAssignmentsClient, type AssignmentsClient, type WorkerAssignment } from './assignmentsClient'
import { AssignmentInbox } from './AssignmentInbox'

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
