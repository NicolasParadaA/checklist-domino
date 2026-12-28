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
const oldVersionId = 'a3333333-3333-4333-8333-333333333333'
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
    id: oldVersionId,
    templateId,
    version: 1,
    title: 'Montacargas',
    area: 'vehicles',
    publishedAt: '2026-12-01T10:00:00Z',
    answerSchema: 2,
  },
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
  const versionGroup = await screen.findByRole('radiogroup', {
    name: /Checklist a asignar/,
  })
  const worker = screen.getByRole('combobox', { name: /Trabajador/ })
  await waitFor(() => expect(worker).toBeEnabled())
  return {
    versionGroup,
    olderToggle: screen.getByRole('checkbox', {
      name: 'Ver versiones antiguas',
    }) as HTMLInputElement,
    worker: worker as HTMLSelectElement,
    dueOn: screen.getByLabelText(/Fecha de vencimiento/) as HTMLInputElement,
    submit: screen.getByRole('button', {
      name: 'Asignar checklist versionada',
    }) as HTMLButtonElement,
    refresh: screen.getByRole('button', {
      name: 'Actualizar opciones',
    }) as HTMLButtonElement,
    form: screen.getByRole('form', {
      name: 'Asignar checklist versionada',
    }) as HTMLFormElement,
  }
}

async function chooseVersion(
  user: ReturnType<typeof setupUser>,
  name: RegExp,
) {
  await user.click(screen.getByRole('radio', { name }))
}

async function fillValid(
  user: ReturnType<typeof setupUser>,
  fields: Awaited<ReturnType<typeof readyFields>>,
  overrides: Partial<{ versionName: RegExp; workerId: string; dueOn: string }> = {},
) {
  await chooseVersion(user, overrides.versionName ?? /Vehículos · v2/)
  await user.selectOptions(fields.worker, overrides.workerId ?? workerId)
  fireEvent.change(fields.dueOn, {
    target: { value: overrides.dueOn ?? '2026-12-31' },
  })
}

describe('VersionedAssignmentsPanel', () => {
  it('loads only latest published v2 choices and confirms a success with the returned assignment id', async () => {
    const pending = deferred<VersionedAssignmentsResult<{ readonly id: string }>>()
    const create = vi.fn<VersionedAssignmentsClient['create']>(() => pending.promise)
    const client = fakeClient({ create })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)

    const fields = await readyFields()
    expect(screen.getByRole('heading', { name: 'Asignar checklist versionada' })).toBeInTheDocument()
    expect(screen.getByText(
      'Elige la checklist publicada, el trabajador y la fecha de vencimiento.',
    )).toBeInTheDocument()
    expect(fields.versionGroup).toHaveAccessibleName('Checklist a asignar')
    expect(within(fields.versionGroup).getAllByRole('radio').map((radio) => radio.getAttribute('value')))
      .toEqual([versionId, otherVersionId])
    expect(screen.queryByRole('radio', { name: /Vehículos · v1/ })).not.toBeInTheDocument()
    expect(within(fields.versionGroup).getAllByText('Última publicada')).toHaveLength(2)
    expect(screen.getByText(
      'Se muestra solo la última versión publicada de cada checklist.',
    )).toBeInTheDocument()
    expect(fields.olderToggle).not.toBeChecked()
    expect(fields.olderToggle).toHaveAccessibleName('Ver versiones antiguas')
    expect(fields.olderToggle).toHaveAccessibleDescription(
      'Muéstralas para asignar explícitamente una versión anterior.',
    )
    expect(fields.worker.tagName).toBe('SELECT')
    expect(fields.worker).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(fields.form).toHaveClass('grid', 'gap-4')
    expect(fields.worker).toHaveDisplayValue('Selecciona un trabajador')
    expect(within(fields.worker).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Selecciona un trabajador',
      'ana@example.test',
      otherWorkerId,
    ])
    expect(fields.dueOn).toHaveAccessibleDescription(
      'Fecha del calendario; se guarda tal cual, sin convertirla a otra zona horaria.',
    )

    await fillValid(user, fields, {
      versionName: /Instalaciones · v1/,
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
    expect(screen.getByRole('radio', { name: /Instalaciones · v1/ })).not.toBeChecked()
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
    expect(within(fields.versionGroup).queryAllByRole('radio')).toHaveLength(0)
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
    expect(fields.versionGroup).toHaveAttribute('aria-invalid', 'true')
    expect(fields.worker).toHaveAttribute('aria-invalid', 'true')
    expect(fields.dueOn).toHaveAttribute('aria-invalid', 'true')

    await chooseVersion(user, /Vehículos · v2/)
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
    expect(fields.versionGroup).not.toHaveAttribute('aria-invalid')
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
      expect(screen.getByRole('radio', { name: /Vehículos · v2/ })).toBeChecked()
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
    expect(screen.getByRole('radio', { name: /Vehículos · v2/ })).toBeEnabled()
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
    await waitFor(() => expect(
      screen.getByRole('button', { name: 'Asignar checklist versionada' }),
    ).toBeEnabled())
    expect(second.listPublished).toHaveBeenCalledTimes(1)
    expect(second.listWorkers).toHaveBeenCalledTimes(1)
    expect(second.create).not.toHaveBeenCalled()
    expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: /Trabajador/ })).toHaveValue('')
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

  it('shows only the latest version per templateId even with duplicate titles and reveals old versions only via the toggle', async () => {
    const duplicateTitles: readonly VersionedPublishedAssignment[] = [
      {
        id: oldVersionId,
        templateId,
        version: 1,
        title: 'Montacargas',
        area: 'vehicles',
        publishedAt: '2026-12-01T10:00:00Z',
        answerSchema: 2,
      },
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
        title: 'Montacargas',
        area: 'premises',
        publishedAt,
        answerSchema: 2,
      },
    ]
    const client = fakeClient({
      listPublished: vi.fn(async () => ({ ok: true as const, data: duplicateTitles })),
    })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()

    expect(within(fields.versionGroup).getAllByRole('radio').map((radio) => radio.getAttribute('value')))
      .toEqual([versionId, otherVersionId])
    expect(screen.getByRole('radio', { name: /Vehículos · v2/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Instalaciones · v1/ })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Vehículos · v1/ })).not.toBeInTheDocument()
    expect(within(fields.versionGroup).getAllByText('Última publicada')).toHaveLength(2)
    expect(fields.olderToggle).not.toBeChecked()
    expect(screen.getByText('Se muestra solo la última versión publicada de cada checklist.'))
      .toBeInTheDocument()

    await user.click(fields.olderToggle)
    expect(fields.olderToggle).toBeChecked()
    expect(screen.getByText(
      'Se muestran todas las versiones publicadas porque activaste «Ver versiones antiguas».',
    )).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Vehículos · v1/ })).toBeInTheDocument()
    expect(fields.olderToggle).toHaveAccessibleDescription(
      'Mostrando versiones anteriores publicadas.',
    )
    const olderGroup = screen.getByRole('radiogroup', { name: 'Versiones antiguas' })
    expect(within(olderGroup).getByRole('radio', { name: /Vehículos · v1/ })).toBeInTheDocument()
    expect(within(olderGroup).getByText('Versión antigua')).toBeInTheDocument()
    expect(within(fields.versionGroup).getAllByText('Última publicada')).toHaveLength(2)
  })

  it('allows explicit older-version assignment and shows its summary and amber warning states', async () => {
    const create = vi.fn<VersionedAssignmentsClient['create']>(
      async () => ({ ok: true, data: { id: assignmentId } }),
    )
    const client = fakeClient({ create })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()
    const summary = screen.getByRole('complementary', {
      name: 'Resumen de la asignación',
    })

    expect(within(summary).getAllByText('Sin seleccionar')).toHaveLength(2)
    expect(within(summary).getByText('Sin definir')).toBeInTheDocument()
    expect(within(summary).queryByText('Asignarás una versión antigua.'))
      .not.toBeInTheDocument()

    await chooseVersion(user, /Vehículos · v2/)
    expect(within(summary).getByText('Montacargas')).toBeInTheDocument()
    expect(within(summary).getByText('Vehículos · v2 · Última publicada')).toBeInTheDocument()
    expect(within(summary).queryByText('Asignarás una versión antigua.'))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Vehículos · v1/ })).not.toBeInTheDocument()

    await user.click(fields.olderToggle)
    await chooseVersion(user, /Vehículos · v1/)
    expect(within(summary).getByText('Montacargas')).toBeInTheDocument()
    expect(within(summary).getByText('Versión antigua · v1')).toBeInTheDocument()
    expect(within(summary).getByText('Vehículos · v1')).toBeInTheDocument()
    expect(within(summary).getByText('Asignarás una versión antigua.')).toBeInTheDocument()
    expect(within(summary).getByText('La última publicada de esta checklist es v2.'))
      .toBeInTheDocument()
    expect(screen.getByText('Versión antigua seleccionada explícitamente.')).toBeInTheDocument()

    await user.selectOptions(fields.worker, workerId)
    fireEvent.change(fields.dueOn, { target: { value: '2027-01-05' } })
    expect(within(summary).getByText('ana@example.test')).toBeInTheDocument()
    expect(within(summary).getByText('2027-01-05')).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()

    await user.click(fields.submit)
    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0]).toMatchObject({
      versionId: oldVersionId,
      workerId,
      dueOn: '2027-01-05',
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Asignación versionada creada: Montacargas · Vehículos · v1 para ana@example.test vence el 2027-01-05. Identificador: ${assignmentId}.`,
    )
  })

  it('clears a hidden old-version selection and rotates the creation key when old versions are hidden again', async () => {
    const randomUuid = vi.spyOn(crypto, 'randomUUID')
    try {
      const client = fakeClient()
      const user = setupUser()
      render(<VersionedAssignmentsPanel client={client} />)
      const fields = await readyFields()

      const beforeToggleOn = randomUuid.mock.calls.length
      await user.click(fields.olderToggle)
      expect(randomUuid.mock.calls.length).toBe(beforeToggleOn)

      const beforeOldSelection = randomUuid.mock.calls.length
      await chooseVersion(user, /Vehículos · v1/)
      expect(randomUuid.mock.calls.length).toBe(beforeOldSelection + 1)
      expect(screen.getByRole('radio', { name: /Vehículos · v1/ })).toBeChecked()
      expect(screen.getByText('Asignarás una versión antigua.')).toBeInTheDocument()

      const beforeHide = randomUuid.mock.calls.length
      await user.click(fields.olderToggle)
      expect(randomUuid.mock.calls.length).toBe(beforeHide + 1)
      expect(fields.olderToggle).not.toBeChecked()
      expect(screen.queryByRole('radio', { name: /Vehículos · v1/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument()
      expect(screen.queryByText('Asignarás una versión antigua.')).not.toBeInTheDocument()
      expect(client.create).not.toHaveBeenCalled()
      expect(screen.queryByText(/Asignación versionada creada/)).not.toBeInTheDocument()
      expect(screen.getByRole('radio', { name: /Vehículos · v2/ })).toBeEnabled()
    } finally {
      randomUuid.mockRestore()
    }
  })

  it('keeps a latest-version selection and its creation key when old versions are hidden', async () => {
    const randomUuid = vi.spyOn(crypto, 'randomUUID')
    try {
      const client = fakeClient()
      const user = setupUser()
      render(<VersionedAssignmentsPanel client={client} />)
      const fields = await readyFields()
      await chooseVersion(user, /Vehículos · v2/)

      const beforeToggles = randomUuid.mock.calls.length
      await user.click(fields.olderToggle)
      await user.click(fields.olderToggle)
      expect(randomUuid.mock.calls.length).toBe(beforeToggles)
      expect(screen.getByRole('radio', { name: /Vehículos · v2/ })).toBeChecked()
      const summary = screen.getByRole('complementary', {
        name: 'Resumen de la asignación',
      })
      expect(within(summary).getByText('Vehículos · v2 · Última publicada'))
        .toBeInTheDocument()
      expect(within(summary).queryByText('Asignarás una versión antigua.'))
        .not.toBeInTheDocument()
      expect(client.create).not.toHaveBeenCalled()
    } finally {
      randomUuid.mockRestore()
    }
  })

  it('classifies equal-version duplicate published entries consistently in badges, summary and warnings', async () => {
    const duplicateVersionId = 'a4444444-4444-4444-8444-444444444444'
    const equalDuplicates: readonly VersionedPublishedAssignment[] = [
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
        id: duplicateVersionId,
        templateId,
        version: 2,
        title: 'Montacargas renombrada',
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
    const client = fakeClient({
      listPublished: vi.fn(async () => ({ ok: true as const, data: equalDuplicates })),
    })
    const user = setupUser()
    render(<VersionedAssignmentsPanel client={client} />)
    const fields = await readyFields()

    expect(within(fields.versionGroup).getAllByRole('radio').map((radio) => radio.getAttribute('value')))
      .toEqual([versionId, otherVersionId])
    expect(within(fields.versionGroup).getAllByText('Última publicada')).toHaveLength(2)
    expect(screen.queryByRole('radio', { name: /Montacargas renombrada/ })).not.toBeInTheDocument()

    await user.click(fields.olderToggle)
    const olderGroup = screen.getByRole('radiogroup', { name: 'Versiones antiguas' })
    expect(within(olderGroup).getByRole('radio', { name: /Montacargas renombrada/ }))
      .toBeInTheDocument()
    expect(within(olderGroup).getByText('Versión antigua')).toBeInTheDocument()
    expect(within(fields.versionGroup).getAllByText('Última publicada')).toHaveLength(2)

    await chooseVersion(user, /Montacargas renombrada.*Vehículos · v2/)
    const summary = screen.getByRole('complementary', {
      name: 'Resumen de la asignación',
    })
    expect(within(summary).getByText('Montacargas renombrada')).toBeInTheDocument()
    expect(within(summary).getByText('Versión antigua · v2')).toBeInTheDocument()
    expect(within(summary).getByText('Vehículos · v2')).toBeInTheDocument()
    expect(within(summary).getByText('Asignarás una versión antigua.')).toBeInTheDocument()
    expect(within(summary).getByText('La última publicada de esta checklist es v2.'))
      .toBeInTheDocument()
    expect(screen.getByText('Versión antigua seleccionada explícitamente.')).toBeInTheDocument()
  })

  it('clears a latest selection that becomes old after refresh and rotates the creation key for the next submit', async () => {
    const newerVersionId = 'a5555555-5555-4555-8555-555555555555'
    const refreshedVersions: readonly VersionedPublishedAssignment[] = [
      ...versions,
      {
        id: newerVersionId,
        templateId,
        version: 3,
        title: 'Montacargas',
        area: 'vehicles',
        publishedAt: '2026-12-10T10:00:00Z',
        answerSchema: 2,
      },
    ]
    const listPublished = vi.fn<VersionedAssignmentsClient['listPublished']>()
      .mockResolvedValueOnce({ ok: true, data: versions })
      .mockResolvedValueOnce({ ok: true, data: refreshedVersions })
    const create = vi.fn<VersionedAssignmentsClient['create']>(
      async () => ({ ok: true, data: { id: assignmentId } }),
    )
    const client = fakeClient({ listPublished, create })
    const generatedKeys: string[] = []
    const originalRandomUuid = crypto.randomUUID.bind(crypto)
    const randomUuid = vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      const key = originalRandomUuid()
      generatedKeys.push(key)
      return key
    })
    try {
      const user = setupUser()
      render(<VersionedAssignmentsPanel client={client} />)
      const fields = await readyFields()
      await fillValid(user, fields)
      const keyBeforeRefresh = generatedKeys.at(-1)
      expect(keyBeforeRefresh).toMatch(UUID_PATTERN)
      const keysBeforeRefresh = generatedKeys.length

      await user.click(fields.refresh)
      await waitFor(() => expect(listPublished).toHaveBeenCalledTimes(2))
      expect(await screen.findByRole('radio', { name: /Vehículos · v3/ })).toBeEnabled()
      expect(screen.queryByRole('radio', { name: /Vehículos · v2/ })).not.toBeInTheDocument()
      expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument()
      const summary = screen.getByRole('complementary', {
        name: 'Resumen de la asignación',
      })
      expect(within(summary).getByText('Sin seleccionar')).toBeInTheDocument()
      expect(within(summary).queryByText('Montacargas')).not.toBeInTheDocument()
      expect(screen.queryByText('Asignarás una versión antigua.')).not.toBeInTheDocument()
      expect(generatedKeys.length).toBe(keysBeforeRefresh + 1)
      const keyAfterRefresh = generatedKeys.at(-1)
      expect(keyAfterRefresh).toMatch(UUID_PATTERN)
      expect(keyAfterRefresh).not.toBe(keyBeforeRefresh)
      expect(create).not.toHaveBeenCalled()

      await chooseVersion(user, /Vehículos · v3/)
      const keyForNextSubmit = generatedKeys.at(-1)
      expect(keyForNextSubmit).toMatch(UUID_PATTERN)
      expect(keyForNextSubmit).not.toBe(keyBeforeRefresh)
      expect(keyForNextSubmit).not.toBe(keyAfterRefresh)
      expect(fields.worker).toHaveValue(workerId)
      expect(fields.dueOn).toHaveValue('2026-12-31')
      await user.click(fields.submit)
      expect(create).toHaveBeenCalledTimes(1)
      expect(create.mock.calls[0][0]).toMatchObject({
        versionId: newerVersionId,
        workerId,
        dueOn: '2026-12-31',
      })
      expect(create.mock.calls[0][0].creationKey).toBe(keyForNextSubmit)
    } finally {
      randomUuid.mockRestore()
    }
  })
})
