import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { AssignmentsClient } from '../api/assignmentsClient'
import { AssignmentForm } from './AssignmentForm'

const versions = [
  { id: 'version-1', title: 'Montacargas', area: 'vehicles', version: 1 },
  { id: 'version-2', title: 'Bodega', area: 'premises', version: 3 },
] as const

const workers = [
  { id: 'worker-1', email: 'ana@example.test' },
  { id: 'worker-2', email: null },
] as const

function fakeClient(overrides: Partial<AssignmentsClient> = {}): AssignmentsClient {
  return {
    listPublished: vi.fn(async () => ({ ok: true as const, data: versions })),
    listWorkers: vi.fn(async () => ({ ok: true as const, data: workers })),
    create: vi.fn(async () => ({ ok: true as const, data: { id: 'assignment-1' } })),
    listMine: vi.fn(),
    ...overrides,
  }
}

async function readyFields() {
  const version = await screen.findByLabelText(/Versión publicada/)
  await waitFor(() => expect(version).toBeEnabled())
  return {
    version,
    worker: screen.getByLabelText(/Trabajador/),
    dueOn: screen.getByLabelText(/Fecha de vencimiento/),
    submit: screen.getByRole('button', { name: 'Asignar checklist' }),
  }
}

it('assigns the chosen published version to the chosen worker with its calendar date', async () => {
  let finishCreate: () => void = () => {}
  const create = vi.fn<AssignmentsClient['create']>(
    () => new Promise((resolve) => {
      finishCreate = () => resolve({ ok: true, data: { id: 'assignment-1' } })
    }),
  )
  const client = fakeClient({ create })
  const user = userEvent.setup()
  render(<AssignmentForm client={client} />)

  const { version, worker, dueOn, submit } = await readyFields()
  expect(version).toHaveTextContent('Montacargas · Vehículos · v1')
  expect(version).toHaveTextContent('Bodega · Instalaciones · v3')
  expect(worker).toHaveTextContent('ana@example.test')
  expect(worker).toHaveTextContent('worker-2')

  await user.selectOptions(version, 'version-2')
  await user.selectOptions(worker, 'worker-1')
  fireEvent.change(dueOn, { target: { value: '2026-12-31' } })
  await user.click(submit)

  expect(create).toHaveBeenCalledExactlyOnceWith({
    versionId: 'version-2',
    workerId: 'worker-1',
    dueOn: '2026-12-31',
  })
  expect(screen.getByRole('button', { name: 'Asignando…' })).toBeDisabled()

  finishCreate()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Asignación creada: Bodega · Instalaciones · v3 para ana@example.test vence el 2026-12-31 y aparecerá en su bandeja.',
  )
  expect(screen.getByRole('button', { name: 'Asignar checklist' })).toBeDisabled()
  expect(version).toHaveValue('')
  expect(dueOn).toHaveValue('')
})

it('renders labeled, full-width native selects in a responsive PREVEO form', async () => {
  render(<AssignmentForm client={fakeClient()} />)

  const { version, worker, dueOn } = await readyFields()
  const form = screen.getByRole('form', { name: 'Asignar checklist' })

  expect(version.tagName).toBe('SELECT')
  expect(worker.tagName).toBe('SELECT')
  expect(version).toHaveAccessibleName(/Versión publicada/)
  expect(worker).toHaveAccessibleName(/Trabajador/)
  expect(version).toHaveClass('min-h-11', 'w-full', 'min-w-0')
  expect(worker).toHaveClass('min-h-11', 'w-full', 'min-w-0')
  expect(form).toHaveClass('grid', 'gap-4')
  expect(version).toHaveValue('')
  expect(worker).toHaveValue('')
  expect(version).toHaveDisplayValue('Selecciona una versión publicada')
  expect(worker).toHaveDisplayValue('Selecciona un trabajador')
  expect(dueOn).toHaveAccessibleName('Fecha de vencimiento')
  expect(dueOn).toHaveAccessibleDescription('Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.')
})

it('blocks a retry after an unconfirmed create and points to the worker inbox', async () => {
  const client = fakeClient({
    create: vi.fn(async () => ({ ok: false as const, reason: 'unconfirmed' as const })),
  })
  const user = userEvent.setup()
  render(<AssignmentForm client={client} />)

  const { version, worker, dueOn, submit } = await readyFields()
  await user.selectOptions(version, 'version-1')
  await user.selectOptions(worker, 'worker-2')
  fireEvent.change(dueOn, { target: { value: '2026-11-30' } })
  await user.click(submit)

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Verifica la bandeja del trabajador antes de volver a intentar',
  )
  expect(screen.getByRole('button', { name: 'Asignar checklist' })).toBeDisabled()
  expect(dueOn).toHaveValue('2026-11-30')

  await user.click(screen.getByRole('button', { name: 'Actualizar opciones' }))
  await waitFor(() => expect(version).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Asignar checklist' })).toBeDisabled()
  expect(client.create).toHaveBeenCalledTimes(1)
})

it('explains when there is nothing to assign and keeps the action disabled', async () => {
  render(<AssignmentForm client={fakeClient({
    listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
    listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
  })} />)

  expect(await screen.findByText('No hay versiones publicadas todavía.')).toBeInTheDocument()
  expect(screen.getByText('No hay trabajadores disponibles.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Asignar checklist' })).toBeDisabled()
  expect(screen.getByLabelText(/Versión publicada/)).toHaveValue('')
})

it('reports a failed options load without offering an assignment', async () => {
  render(<AssignmentForm client={fakeClient({
    listWorkers: vi.fn(async () => ({ ok: false as const, reason: 'unauthorized' as const })),
  })} />)

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'No pudimos cargar las versiones publicadas y los trabajadores.',
  )
  expect(screen.getByRole('button', { name: 'Asignar checklist' })).toBeDisabled()
})
