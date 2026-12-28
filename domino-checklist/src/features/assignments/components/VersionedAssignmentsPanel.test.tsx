import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import {
  VersionedAssignmentsPanel,
  type VersionedAssignmentWorker,
  type VersionedAssignmentsClient,
  type VersionedAssignmentsResult,
  type VersionedPublishedAssignment,
} from '../index'

const versionId = 'a1111111-1111-4111-8111-111111111111'
const otherVersionId = 'a2222222-2222-4222-8222-222222222222'
const templateId = 'b1111111-1111-4111-8111-111111111111'
const otherTemplateId = 'b2222222-2222-4222-8222-222222222222'
const workerId = '44444444-4444-4444-8444-444444444444'
const otherWorkerId = '55555555-5555-4555-8555-555555555555'
const assignmentId = '9b2f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const otherAssignmentId = 'abababab-abab-4bab-8bab-abababababab'
const publishedAt = '2026-12-09T10:00:00Z'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const versions: readonly VersionedPublishedAssignment[] = [
  {
    id: versionId,
    templateId,
    version: 2,
    title: 'Montacargas',
    area: 'vehicles',
    publishedAt,
    answerSchema: 2,
  },
  {
    id: otherVersionId,
    templateId: otherTemplateId,
    version: 1,
    title: 'Bodega',
    area: 'premises',
    publishedAt,
    answerSchema: 2,
  },
]

const workers: readonly VersionedAssignmentWorker[] = [
  { id: workerId, email: 'ana@example.test' },
  { id: otherWorkerId, email: null },
]

function fakeClient(overrides: Partial<VersionedAssignmentsClient> = {}): VersionedAssignmentsClient {
  return {
    listPublished: vi.fn<VersionedAssignmentsClient['listPublished']>(
      async () => ({ ok: true, data: versions }),
    ),
    listWorkers: vi.fn<VersionedAssignmentsClient['listWorkers']>(
      async () => ({ ok: true, data: workers }),
    ),
    create: vi.fn<VersionedAssignmentsClient['create']>(
      async () => ({ ok: true, data: { id: assignmentId } }),
    ),
    ...overrides,
  }
}

function setupUser() {
  // Keep real pointer/focus behavior without setTimeout delays between events.
  return userEvent.setup({ delay: null })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

async function readyFields() {
  const version = await screen.findByLabelText(/Versión publicada/)
  await waitFor(() => expect(version).toBeEnabled())
  return {
    version,
    worker: screen.getByLabelText(/Trabajador/),
    dueOn: screen.getByLabelText(/Fecha de vencimiento/),
    submit: screen.getByRole('button', { name: 'Asignar checklist versionada' }),
    refresh: screen.getByRole('button', { name: 'Actualizar opciones' }),
    form: screen.getByRole('form', { name: 'Asignar checklist versionada' }),
  }
}

async function fillValid(
  user: ReturnType<typeof setupUser>,
  fields: Awaited<ReturnType<typeof readyFields>>,
  overrides: Partial<{ versionId: string; workerId: string; dueOn: string }> = {},
) {
  await user.selectOptions(fields.version, overrides.versionId ?? versionId)
  await user.selectOptions(fields.worker, overrides.workerId ?? workerId)
  fireEvent.change(fields.dueOn, { target: { value: overrides.dueOn ?? '2026-12-31' } })
}

describe('VersionedAssignmentsPanel', () => {
  it('loads only published v2 choices and confirms a success with the returned assignment id', async () => {
    const pending = deferred<VersionedAssignmentsResult<{ readonly id: string }>>()
    const create = vi.fn<VersionedAssignmentsClient['create']>(() => pending.promise)
    const client = fakeClient({ create })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)

    const fields = await readyFields()
    expect(screen.getByRole('heading', { name: 'Asignar checklist versionada' })).toBeInTheDocument()
    expect(fields.version.tagName).toBe('SELECT')
    expect(fields.worker.tagName).toBe('SELECT')
    expect(fields.version).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(fields.worker).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(fields.form).toHaveClass('grid', 'gap-4')
    expect(fields.version).toHaveDisplayValue('Selecciona una versión publicada')
    expect(fields.worker).toHaveDisplayValue('Selecciona un trabajador')
    expect(within(fields.version).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Selecciona una versión publicada',
      'Montacargas · Vehículos · v2',
      'Bodega · Instalaciones · v1',
    ])
    expect(within(fields.worker).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Selecciona un trabajador',
      'ana@example.test',
      otherWorkerId,
    ])
    expect(fields.dueOn).toHaveAccessibleDescription(
      'Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.',
    )

    await fillValid(user, fields, {
      versionId: otherVersionId,
      workerId,
      dueOn: '2028-02-29',
    })
    await user.click(fields.submit)

    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0]).toEqual({
      versionId: otherVersionId,
      workerId,
      dueOn: '2028-02-29',
      creationKey: expect.stringMatching(UUID_PATTERN),
    })
    expect(screen.getByRole('button', { name: 'Asignando…' })).toBeDisabled()
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()

    await act(async () => {
      pending.resolve({ ok: true, data: { id: assignmentId } })
    })
    const confirmation = await screen.findByRole('alert')
    expect(confirmation).toHaveTextContent(
      `Asignación versionada creada: Bodega · Instalaciones · v1 para ana@example.test vence el 2028-02-29. Identificador: ${assignmentId}.`,
    )
    expect(fields.version).toHaveValue('')
    expect(fields.worker).toHaveValue('')
    expect(fields.dueOn).toHaveValue('')
    expect(client.listPublished).toHaveBeenCalledTimes(1)
    expect(client.listWorkers).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('explains empty published or worker lists without offering a stale choice', async () => {
    const client = fakeClient({
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
    })
    render(<VersionedAssignmentsPanel client={client} />)

    const fields = await readyFields()
    expect(screen.getByText('No hay versiones publicadas versionadas todavía.')).toBeInTheDocument()
    expect(screen.getByText('No hay trabajadores disponibles.')).toBeInTheDocument()
    expect(fields.version).toHaveValue('')
    expect(fields.worker).toHaveValue('')
    expect(client.create).not.toHaveBeenCalled()
  })

  it('validates missing selections and an invalid calendar day client-side without posting', async () => {
    const client = fakeClient()
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()

    await user.click(fields.submit)
    expect(client.create).not.toHaveBeenCalled()
    const errors = await screen.findByRole('alert')
    expect(errors).toHaveTextContent('Selecciona una versión publicada vigente.')
    expect(errors).toHaveTextContent('Selecciona un trabajador vigente.')
    expect(errors).toHaveTextContent(
      'Ingresa una fecha de vencimiento válida con el formato AAAA-MM-DD.',
    )
    expect(fields.version).toHaveAttribute('aria-invalid', 'true')
    expect(fields.worker).toHaveAttribute('aria-invalid', 'true')
    expect(fields.dueOn).toHaveAttribute('aria-invalid', 'true')

    await user.selectOptions(fields.version, versionId)
    await user.selectOptions(fields.worker, workerId)
    fireEvent.change(fields.dueOn, { target: { value: '2026-02-30' } })
    await user.click(fields.submit)
    expect(client.create).not.toHaveBeenCalled()
    const nextErrors = await screen.findByRole('alert')
    expect(nextErrors).toHaveTextContent(
      'Ingresa una fecha de vencimiento válida con el formato AAAA-MM-DD.',
    )
    expect(nextErrors).not.toHaveTextContent('Selecciona una versión publicada vigente.')
    expect(nextErrors).not.toHaveTextContent('Selecciona un trabajador vigente.')
    expect(fields.version).not.toHaveAttribute('aria-invalid')
    expect(fields.worker).not.toHaveAttribute('aria-invalid')
    expect(fields.dueOn).toHaveAttribute('aria-invalid', 'true')
    expect(fields.dueOn).toHaveAccessibleDescription(
      'Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria. Ingresa una fecha de vencimiento válida con el formato AAAA-MM-DD.',
    )
  })

  it('prevents duplicate POSTs with a synchronous single-flight submit lock', async () => {
    const pending = deferred<VersionedAssignmentsResult<{ readonly id: string }>>()
    const create = vi.fn<VersionedAssignmentsClient['create']>(() => pending.promise)
    const client = fakeClient({ create })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()
    await fillValid(user, fields)

    fireEvent.submit(fields.form)
    fireEvent.submit(fields.form)
    expect(create).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Asignando…' })).toBeDisabled()

    await act(async () => {
      pending.resolve({ ok: true, data: { id: assignmentId } })
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('Asignación versionada creada')
    expect(create).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['unavailable', { ok: false as const, reason: 'unavailable' as const }],
    ['thrown', new Error('network')],
  ])(
    'leaves an uncertain %s create unconfirmed, never auto-resubmits, and recovers only manually',
    async (_name, firstResult) => {
      const create = vi.fn<VersionedAssignmentsClient['create']>()
        .mockImplementationOnce(async () => {
          if (firstResult instanceof Error) throw firstResult
          return firstResult
        })
        .mockResolvedValueOnce({ ok: true, data: { id: assignmentId } })
      const client = fakeClient({ create })
      const user = setupUser()
      render(<VersionedAssignmentsPanel client={client} />)
      const fields = await readyFields()
      await fillValid(user, fields)

      await user.click(fields.submit)
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('No pudimos confirmar la asignación. No se reenviará automáticamente')
      expect(alert).toHaveTextContent('Actualizar opciones')
      expect(create).toHaveBeenCalledTimes(1)
      const firstInput = create.mock.calls[0][0]
      expect(firstInput.creationKey).toMatch(UUID_PATTERN)
      expect(firstInput).toMatchObject({
        versionId,
        workerId,
        dueOn: '2026-12-31',
      })
      expect(screen.getByRole('button', { name: 'Asignar checklist versionada' })).toBeDisabled()
      expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()

      fireEvent.submit(fields.form)
      expect(create).toHaveBeenCalledTimes(1)

      await user.click(fields.refresh)
      await waitFor(() => expect(client.listPublished).toHaveBeenCalledTimes(2))
      expect(client.listWorkers).toHaveBeenCalledTimes(2)
      expect(create).toHaveBeenCalledTimes(1)
      await waitFor(() => expect(
        screen.queryByText(/No pudimos confirmar la asignación/),
      ).not.toBeInTheDocument())
      expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
      await waitFor(() => expect(
        screen.getByRole('button', { name: 'Asignar checklist versionada' }),
      ).toBeEnabled())

      await user.click(screen.getByRole('button', { name: 'Asignar checklist versionada' }))
      expect(create).toHaveBeenCalledTimes(2)
      expect(create.mock.calls[1][0]).toEqual(firstInput)
      expect(await screen.findByRole('alert')).toHaveTextContent(`Identificador: ${assignmentId}`)
    },
  )

  it('rotates the creation key after a confirmed assignment so the same selection creates a new request', async () => {
    const create = vi.fn<VersionedAssignmentsClient['create']>()
      .mockResolvedValueOnce({ ok: true, data: { id: assignmentId } })
      .mockResolvedValueOnce({ ok: true, data: { id: otherAssignmentId } })
    const client = fakeClient({ create })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()
    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(await screen.findByRole('alert')).toHaveTextContent(`Identificador: ${assignmentId}`)
    expect(create).toHaveBeenCalledTimes(1)
    const firstInput = create.mock.calls[0][0]

    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(await screen.findByRole('alert')).toHaveTextContent(`Identificador: ${otherAssignmentId}`)
    expect(create).toHaveBeenCalledTimes(2)
    expect(create.mock.calls[1][0]).toMatchObject({
      versionId,
      workerId,
      dueOn: '2026-12-31',
    })
    expect(create.mock.calls[1][0].creationKey).toMatch(UUID_PATTERN)
    expect(create.mock.calls[1][0].creationKey).not.toBe(firstInput.creationKey)
  })

  it('rotates the creation key when selection changes, but never auto-submits', async () => {
    const create = vi.fn<VersionedAssignmentsClient['create']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, data: { id: assignmentId } })
    const client = fakeClient({ create })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()
    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos confirmar la asignación')
    expect(create).toHaveBeenCalledTimes(1)
    const uncertainInput = create.mock.calls[0][0]

    fireEvent.change(fields.dueOn, { target: { value: '2027-01-15' } })
    await Promise.resolve()
    expect(create).toHaveBeenCalledTimes(1)
    await user.click(fields.refresh)
    await waitFor(() => expect(
      screen.getByRole('button', { name: 'Asignar checklist versionada' }),
    ).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Asignar checklist versionada' }))
    expect(create).toHaveBeenCalledTimes(2)
    expect(create.mock.calls[1][0]).toMatchObject({
      versionId,
      workerId,
      dueOn: '2027-01-15',
    })
    expect(create.mock.calls[1][0].creationKey).toMatch(UUID_PATTERN)
    expect(create.mock.calls[1][0].creationKey).not.toBe(uncertainInput.creationKey)
  })

  it.each([
    ['missing', /La versión publicada o el trabajador ya no está disponible/, true],
    ['unauthorized', /No tienes permiso para asignar checklists versionadas/, false],
    ['unsupported', /no admite asignaciones versionadas o el servicio no está disponible/, false],
    ['invalid', /El servidor rechazó los datos de la asignación/, false],
  ] as const)(
    'shows the truthful non-mutating %s failure without retrying or confirming',
    async (reason, pattern, locked) => {
      const create = vi.fn<VersionedAssignmentsClient['create']>(
        async () => ({ ok: false as const, reason }),
      )
      const client = fakeClient({ create })
      const user = setupUser()
      render(<VersionedAssignmentsPanel client={client} />)
      const fields = await readyFields()
      await fillValid(user, fields)

      await user.click(fields.submit)
      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(pattern)
      expect(alert).toHaveTextContent(/no se creó ninguna asignación/i)
      expect(create).toHaveBeenCalledTimes(1)
      const rejectedInput = create.mock.calls[0][0]
      expect(rejectedInput.creationKey).toMatch(UUID_PATTERN)
      expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
      expect(client.listPublished).toHaveBeenCalledTimes(1)
      expect(client.listWorkers).toHaveBeenCalledTimes(1)
      expect(fields.version).toHaveValue(versionId)
      expect(fields.worker).toHaveValue(workerId)
      expect(fields.dueOn).toHaveValue('2026-12-31')
      const submit = screen.getByRole('button', { name: 'Asignar checklist versionada' })
      if (locked) {
        expect(submit).toBeDisabled()
        await user.click(fields.refresh)
        await waitFor(() => expect(
          screen.getByRole('button', { name: 'Asignar checklist versionada' }),
        ).toBeEnabled())
        expect(create).toHaveBeenCalledTimes(1)
        expect(screen.queryByText(/ya no está disponible/)).not.toBeInTheDocument()
      } else {
        expect(submit).toBeEnabled()
      }

      await user.click(screen.getByRole('button', { name: 'Asignar checklist versionada' }))
      expect(create).toHaveBeenCalledTimes(2)
      expect(create.mock.calls[1][0]).toMatchObject({
        versionId,
        workerId,
        dueOn: '2026-12-31',
      })
      expect(create.mock.calls[1][0].creationKey).toMatch(UUID_PATTERN)
      expect(create.mock.calls[1][0].creationKey).not.toBe(rejectedInput.creationKey)
    },
  )

  it.each([
    ['unauthorized', 'No tienes permiso para administrar asignaciones versionadas.'],
    ['unsupported', 'La asignación versionada no está disponible en este proyecto.'],
    ['unavailable', 'No pudimos cargar las versiones publicadas y los trabajadores.'],
  ] as const)('reports a truthful %s options load failure without offering a write', async (reason, copy) => {
    const client = fakeClient({
      listPublished: vi.fn(async () => ({ ok: false as const, reason })),
    })
    render(<VersionedAssignmentsPanel client={client} />)

    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(screen.getByRole('button', { name: 'Asignar checklist versionada' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Actualizar opciones' })).toBeEnabled()
    expect(client.listWorkers).toHaveBeenCalledTimes(1)
    expect(client.create).not.toHaveBeenCalled()
    fireEvent.submit(screen.getByRole('form', { name: 'Asignar checklist versionada' }))
    expect(client.create).not.toHaveBeenCalled()
  })

  it('allows manual refresh recovery after an options load failure without auto-writing', async () => {
    const listPublished = vi.fn<VersionedAssignmentsClient['listPublished']>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ ok: true, data: versions })
    const listWorkers = vi.fn<VersionedAssignmentsClient['listWorkers']>(
      async () => ({ ok: true, data: workers }),
    )
    const client = fakeClient({ listPublished, listWorkers })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos cargar las versiones publicadas y los trabajadores.',
    )
    expect(screen.getByRole('button', { name: 'Asignar checklist versionada' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Actualizar opciones' }))
    await waitFor(() => expect(
      screen.getByRole('button', { name: 'Asignar checklist versionada' }),
    ).toBeEnabled())
    expect(screen.queryByText(
      'No pudimos cargar las versiones publicadas y los trabajadores.',
    )).not.toBeInTheDocument()
    expect(client.listPublished).toHaveBeenCalledTimes(2)
    expect(client.listWorkers).toHaveBeenCalledTimes(2)
    expect(client.create).not.toHaveBeenCalled()
  })

  it('clears stale confirmations on reload and never confirms an unperformed write', async () => {
    const client = fakeClient()
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()
    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(await screen.findByRole('alert')).toHaveTextContent(`Identificador: ${assignmentId}`)

    await user.click(fields.refresh)
    await waitFor(() => expect(
      screen.getByRole('button', { name: 'Asignar checklist versionada' }),
    ).toBeEnabled())
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
    expect(client.create).toHaveBeenCalledTimes(1)

    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(await screen.findByRole('alert')).toHaveTextContent(`Identificador: ${assignmentId}`)

    await user.click(screen.getByRole('button', { name: 'Asignar checklist versionada' }))
    const validation = await screen.findByRole('alert')
    expect(validation).toHaveTextContent('Selecciona una versión publicada vigente.')
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
    expect(client.create).toHaveBeenCalledTimes(2)
  })

  it('ignores a pending write and clears stale state when the client is replaced', async () => {
    const pending = deferred<VersionedAssignmentsResult<{ readonly id: string }>>()
    const first = fakeClient({
      create: vi.fn<VersionedAssignmentsClient['create']>(() => pending.promise),
    })
    const second = fakeClient()
    const user = setupUser()
    const view = render(<VersionedAssignmentsPanel client={first} />)
    const fields = await readyFields()
    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(first.create).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Asignando…' })).toBeDisabled()

    view.rerender(<VersionedAssignmentsPanel client={second} />)
    await waitFor(() => expect(screen.getByLabelText(/Versión publicada/)).toBeEnabled())
    expect(second.listPublished).toHaveBeenCalledTimes(1)
    expect(second.listWorkers).toHaveBeenCalledTimes(1)
    expect(second.create).not.toHaveBeenCalled()
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Versión publicada/)).toHaveValue('')
    expect(screen.getByLabelText(/Trabajador/)).toHaveValue('')
    expect(screen.getByLabelText(/Fecha de vencimiento/)).toHaveValue('')

    await act(async () => {
      pending.resolve({ ok: true, data: { id: assignmentId } })
    })
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Identificador:/)).not.toBeInTheDocument()
    expect(first.create).toHaveBeenCalledTimes(1)
    expect(second.create).not.toHaveBeenCalled()
  })

  it('does not confirm or update a disposed panel after an in-flight write resolves', async () => {
    const pending = deferred<VersionedAssignmentsResult<{ readonly id: string }>>()
    const create = vi.fn<VersionedAssignmentsClient['create']>(() => pending.promise)
    const client = fakeClient({ create })
    const user = setupUser()
    const view = render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()
    await fillValid(user, fields)
    await user.click(fields.submit)
    expect(create).toHaveBeenCalledTimes(1)

    view.unmount()
    await act(async () => {
      pending.resolve({ ok: true, data: { id: assignmentId } })
    })
    expect(create).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
  })
})
