import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  SaveVersionedTemplateDraftInput,
  VersionedTemplateMetadata,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
} from '../api/versionedTemplatesClient'
import type { VersionedAnswerDefinition } from '../model/versionedAnswerModel'
import { VersionedTemplateCreation } from '../index'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ID = {
  d1: '10000000-0000-4000-8000-000000000001',
  d2: '10000000-0000-4000-8000-000000000002',
  d3: '10000000-0000-4000-8000-000000000003',
  q1: '20000000-0000-4000-8000-000000000001',
  version: '50000000-0000-4000-8000-000000000001',
  template: '60000000-0000-4000-8000-000000000001',
  revision: '70000000-0000-4000-8000-000000000001',
  nextRevision: '90000000-0000-4000-8000-000000000001',
  latestRevision: '90000000-0000-4000-8000-000000000002',
  publishedAt: '2026-12-09T10:00:00.000Z',
}

function definition(): VersionedAnswerDefinition {
  return {
    default_options: [
      { id: ID.d1, label: 'Conforme', outcome: 'favorable', credit: 'full' },
      { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
      { id: ID.d3, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
    ],
    questions: [
      { id: ID.q1, prompt: 'Extintor vigente', weight: 10 },
    ],
    audit: { enabled: true, passing_percent: 80 },
  }
}

function draftVersion(overrides: Partial<VersionedTemplateVersion> = {}): VersionedTemplateVersion {
  return {
    id: ID.version,
    templateId: ID.template,
    version: 2,
    title: 'Montacargas diario',
    area: 'vehicles',
    items: ['Extintor vigente'],
    publishedAt: null,
    draftRevision: ID.revision,
    definition: definition(),
    ...overrides,
  }
}

function publishedVersion(overrides: Partial<VersionedTemplateVersion> = {}): VersionedTemplateVersion {
  return draftVersion({
    publishedAt: ID.publishedAt,
    draftRevision: null,
    ...overrides,
  })
}

function metadataFromVersion(version: VersionedTemplateVersion): VersionedTemplateMetadata {
  return {
    id: version.id,
    templateId: version.templateId,
    version: version.version,
    title: version.title,
    area: version.area,
    publishedAt: version.publishedAt,
    answerSchema: 2,
    draftRevision: version.publishedAt === null ? version.draftRevision : null,
  }
}

function v1Metadata(): VersionedTemplateMetadata {
  return {
    id: ID.version,
    templateId: ID.template,
    version: 1,
    title: 'Checklist legado',
    area: 'vehicles',
    publishedAt: null,
    answerSchema: 1,
    draftRevision: null,
  }
}

function savedFrom(
  input: SaveVersionedTemplateDraftInput,
  overrides: Partial<VersionedTemplateVersion> = {},
): VersionedTemplateVersion {
  const creating = input.templateId === null
  return {
    id: creating ? ID.version : input.expectedVersionId,
    templateId: input.templateId ?? ID.template,
    version: creating ? 1 : 2,
    title: input.title,
    area: input.area,
    items: input.definition.questions.map((question) => question.prompt),
    publishedAt: null,
    draftRevision: ID.nextRevision,
    definition: input.definition,
    ...overrides,
  }
}

function fakeClient(overrides: Partial<VersionedTemplatesClient> = {}): VersionedTemplatesClient {
  return {
    list: vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] }),
    listLifecycle: vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({ ok: true, data: [] }),
    read: vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: null }),
    saveDraft: vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    })),
    publish: vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({ ok: false, reason: 'stale' }),
    archive: vi.fn<VersionedTemplatesClient['archive']>().mockResolvedValue({ ok: false, reason: 'stale' }),
    deleteDraft: vi.fn<VersionedTemplatesClient['deleteDraft']>().mockResolvedValue({ ok: false, reason: 'stale' }),
    ...overrides,
  }
}

function setupUser() {
  return userEvent.setup({ delay: null })
}

function renderCreation(client: VersionedTemplatesClient, draftId: string | null = null) {
  const path = draftId === null
    ? '/checklists/nueva'
    : `/checklists/nueva?borrador=${encodeURIComponent(draftId)}`
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/checklists/nueva"
          element={<VersionedTemplateCreation client={client} draftId={draftId} />}
        />
        <Route path="/checklists" element={<p>Biblioteca de checklists</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function findCreationForm() {
  return screen.findByRole('form', { name: 'Crear checklist' })
}

async function findDraftCreationForm() {
  return screen.findByRole('form', { name: 'Editar checklist' })
}

function ChecklistsDestinationProbe() {
  const location = useLocation()
  const navigationType = useNavigationType()
  return <p>{`${location.pathname}${location.search} ${navigationType}`}</p>
}

function renderCreationWithHistory(client: VersionedTemplatesClient, draftId: string) {
  const path = `/checklists/nueva?borrador=${encodeURIComponent(draftId)}`
  return render(
    <MemoryRouter initialEntries={['/checklists?origen=1', path]} initialIndex={1}>
      <Routes>
        <Route
          path="/checklists/nueva"
          element={<VersionedTemplateCreation client={client} draftId={draftId} />}
        />
        <Route path="/checklists" element={<ChecklistsDestinationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('VersionedTemplateCreation', () => {
  it('uses the legacy metadata list route and never lifecycle writes on creation', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
    const archive = vi.fn<VersionedTemplatesClient['archive']>()
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
    renderCreation(fakeClient({ list, listLifecycle, archive, deleteDraft }))

    await findCreationForm()
    expect(list).toHaveBeenCalledExactlyOnceWith()
    expect(listLifecycle).not.toHaveBeenCalled()
    expect(archive).not.toHaveBeenCalled()
    expect(deleteDraft).not.toHaveBeenCalled()
  })

  it('renders the semantic creation screen with numbered sections, summary and publication sidebar', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const user = setupUser()
    renderCreation(fakeClient({ list }))

    const form = await findCreationForm()
    expect(screen.getByRole('link', { name: 'Volver a checklists' })).toHaveAttribute('href', '/checklists')
    expect(screen.getByText('Nueva plantilla')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Crear checklist' })).toBeInTheDocument()
    expect(screen.getByText(
      'Define el título, las respuestas y las preguntas. Guarda el borrador y publícalo cuando esté listo.',
    )).toBeInTheDocument()

    for (const name of [
      'Datos generales',
      'Respuestas predeterminadas',
      'Preguntas',
      'Auditoría',
      'Resumen del checklist',
      'Publicación',
      'Guardar y publicar',
    ]) {
      expect(within(form).getByRole('region', { name })).toBeInTheDocument()
    }

    expect(within(form).getByLabelText('Título')).toBeInTheDocument()
    expect(within(form).getByLabelText('Área')).toBeInTheDocument()
    expect(within(form).getByRole('group', { name: 'Respuestas predeterminadas' })).toHaveClass('border-0', 'p-0')
    expect(within(form).getByRole('group', { name: 'Pregunta 1' })).toBeInTheDocument()
    expect(within(form).getByRole('group', { name: 'Auditoría' })).toHaveClass('border-0', 'p-0')
    expect(within(form).getByLabelText('Activar auditoría')).toBeInTheDocument()
    expect(within(form).getByLabelText('Umbral de aprobación (%)')).toBeInTheDocument()

    const summary = within(form).getByRole('region', { name: 'Resumen del checklist' })
    expect(within(summary).getByText('Borrador nuevo')).toBeInTheDocument()
    expect(within(summary).getByText('1')).toBeInTheDocument()
    expect(within(summary).getByText('3 predeterminadas')).toBeInTheDocument()
    expect(within(summary).getByText('Desactivada')).toBeInTheDocument()

    const publication = within(form).getByRole('region', { name: 'Publicación' })
    expect(within(publication).getByText('Guarda el borrador antes de publicar.')).toBeInTheDocument()
    expect(within(form).getByText(/Guardar y publicar son acciones separadas/)).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
    expect(list).toHaveBeenCalledExactlyOnceWith()

    await user.click(within(form).getByLabelText('Activar auditoría'))
    expect(within(summary).getByText('Activada')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Agregar pregunta' }))
    expect(within(summary).getByText('2')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Agregar respuesta' }))
    expect(within(summary).getByText('4 predeterminadas')).toBeInTheDocument()
  })

  it('recovers from an initial list failure through refresh, opens one creation editor, and then saves and publishes', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValue({ ok: true, data: [] })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    }))
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: true,
      data: publishedVersion({ id: ID.version, version: 1 }),
    })
    const user = setupUser()
    renderCreation(fakeClient({ list, saveDraft, publish }))

    const alert = await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(alert).toHaveTextContent(
      'No pudimos cargar las versiones de checklist. Actualiza la lista para reintentar.',
    )
    expect(screen.queryByRole('form', { name: 'Crear checklist' })).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(1)
    const refresh = screen.getByRole('button', { name: 'Actualizar lista' })
    expect(refresh).toBeEnabled()

    await user.click(refresh)
    const form = await screen.findByRole('form', { name: 'Crear checklist' }, { timeout: 5000 })
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getAllByRole('form', { name: 'Crear checklist' })).toHaveLength(1)
    expect(within(form).getAllByLabelText('Título')).toHaveLength(1)
    expect(screen.getAllByText('Borrador nuevo')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actualizar lista' })).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(screen.getAllByRole('form', { name: 'Crear checklist' })).toHaveLength(1)
    expect(list).toHaveBeenCalledTimes(2)

    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas diario' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'),
      { target: { value: 'Extintor vigente' } },
    )
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const savedInput = saveDraft.mock.calls[0][0]
    if (savedInput.templateId !== null) throw new Error('Expected a create input.')
    expect(savedInput.creationKey).toMatch(UUID_PATTERN)
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v1 publicada.', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.nextRevision)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('form', { name: 'Crear checklist' })).not.toBeInTheDocument()
  }, 5000)

  it('creates and saves a draft separately from publishing with its creation key and latest revision', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockImplementationOnce(async (input) => ({
        ok: true as const,
        data: savedFrom(input, { id: ID.version, version: 1, draftRevision: ID.nextRevision }),
      }))
      .mockImplementationOnce(async (input) => ({
        ok: true as const,
        data: savedFrom(input, { id: ID.version, version: 1, draftRevision: ID.latestRevision }),
      }))
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: true,
      data: publishedVersion({ id: ID.version, version: 1, title: 'Montacargas corregido' }),
    })
    const user = setupUser()
    renderCreation(fakeClient({ list, saveDraft, publish }))

    const form = await findCreationForm()
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(within(form).getByText('Guarda el borrador antes de publicar.')).toBeInTheDocument()

    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas diario' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'),
      { target: { value: 'Extintor vigente' } },
    )
    await user.click(within(form).getByLabelText('Activar auditoría'))
    fireEvent.change(within(form).getByLabelText('Umbral de aprobación (%)'), { target: { value: '80' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Puntaje de la pregunta 1'),
      { target: { value: '10' } },
    )
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()

    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')
    expect(firstInput.creationKey).toMatch(UUID_PATTERN)
    expect(firstInput.title).toBe('Montacargas diario')
    expect(firstInput.area).toBe('vehicles')
    expect(firstInput.definition).toEqual({
      default_options: expect.arrayContaining([
        expect.objectContaining({ label: 'Conforme', outcome: 'favorable', credit: 'full' }),
        expect.objectContaining({ label: 'No conforme', outcome: 'unfavorable', credit: 'zero' }),
        expect.objectContaining({ label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' }),
      ]),
      questions: [expect.objectContaining({ prompt: 'Extintor vigente', weight: 10 })],
      audit: { enabled: true, passing_percent: 80 },
    })
    expect(publish).not.toHaveBeenCalled()
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled()

    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas corregido' } })
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(within(form).getByText('Guarda los cambios del borrador antes de publicar.')).toBeInTheDocument()
    fireEvent.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(publish).not.toHaveBeenCalled()

    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
    expect(saveDraft.mock.calls[1][0]).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.nextRevision,
      title: 'Montacargas corregido',
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))

    expect(await screen.findByText('Versión v1 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.latestRevision)
    expect(saveDraft).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('form', { name: 'Crear checklist' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a checklists' })).toHaveAttribute('href', '/checklists')
  })

  it('freezes an uncertain create and manually retries the exact same idempotent request', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockImplementationOnce(async (input) => ({ ok: true as const, data: savedFrom(input) }))
    const user = setupUser()
    renderCreation(fakeClient({ saveDraft }))

    const form = await findCreationForm()
    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'),
      { target: { value: 'Extintor' } },
    )
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/creación del borrador/i)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')
    expect(firstInput.creationKey).toMatch(UUID_PATTERN)
    expect(within(form).getByLabelText('Título')).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Reintentar guardado' })).toBeEnabled()
    expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()

    await user.click(within(form).getByRole('button', { name: 'Reintentar guardado' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(2)
    expect(saveDraft.mock.calls[1][0]).toBe(firstInput)
    expect(within(form).getByLabelText('Título')).toBeEnabled()
    expect(within(form).queryByRole('button', { name: 'Reintentar guardado' })).not.toBeInTheDocument()
  })

  it('requires a successful manual list refresh after a stale publish fails reconciliation, then allows a manual retry', async () => {
    let savedVersion: VersionedTemplateVersion | null = null
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockImplementationOnce(async () => ({
        ok: true,
        data: [metadataFromVersion(savedVersion!)],
      }))
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => {
      savedVersion = savedFrom(input, { id: ID.version, version: 1, draftRevision: ID.nextRevision })
      return { ok: true as const, data: savedVersion }
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
      .mockResolvedValueOnce({ ok: false, reason: 'stale' })
      .mockResolvedValueOnce({
        ok: true,
        data: publishedVersion({ id: ID.version, version: 1, title: 'Montacargas diario' }),
      })
    const user = setupUser()
    renderCreation(fakeClient({ list, saveDraft, publish }))

    const form = await findCreationForm()
    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas diario' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'),
      { target: { value: 'Extintor vigente' } },
    )
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos confirmar el estado actualizado. Actualiza la lista antes de reintentar.',
    )
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(within(form).getByLabelText('Título')).toBeDisabled()
    expect(within(form).getByRole('button', { name: 'Actualizar lista' })).toBeEnabled()
    expect(publish).toHaveBeenCalledTimes(1)

    await user.click(within(form).getByRole('button', { name: 'Actualizar lista' }))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    expect(await screen.findByText(
      'No se publicó la versión: cambió el borrador o ya no estaba vigente. La lista ya está actualizada; puedes reintentar manualmente.',
    )).toBeInTheDocument()
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    expect(within(form).getByLabelText('Título')).toBeEnabled()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(saveDraft).toHaveBeenCalledTimes(1)

    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v1 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('form', { name: 'Crear checklist' })).not.toBeInTheDocument()
  })

  it('confirms an ambiguous publish only through the authoritative published list row without a second POST', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const,
      data: savedFrom(input, { id: ID.version, version: 1, draftRevision: ID.nextRevision }),
    }))
    const published = publishedVersion({
      id: ID.version,
      version: 1,
      title: 'Montacargas diario',
      draftRevision: null,
    })
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(published)] })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false,
      reason: 'unconfirmed',
    })
    const user = setupUser()
    renderCreation(fakeClient({ list, saveDraft, publish }))

    const form = await findCreationForm()
    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas diario' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'),
      { target: { value: 'Extintor vigente' } },
    )
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))

    expect(await screen.findByText('Versión v1 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.nextRevision)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('form', { name: 'Crear checklist' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
  })

  it('treats an empty draftId as the normal new-template flow', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
    const read = vi.fn<VersionedTemplatesClient['read']>()
    renderCreation(fakeClient({ list, listLifecycle, read }), '')

    const form = await findCreationForm()
    expect(form).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Crear checklist' })).toBeInTheDocument()
    expect(screen.getByText('Nueva plantilla')).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith()
    expect(listLifecycle).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })
})

describe('VersionedTemplateCreation draft editing', () => {
  it('opens a draft once with a truthful opening status, editing heading and form label', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
    let finishRead: (result: Awaited<ReturnType<VersionedTemplatesClient['read']>>) => void = () => {}
    const read = vi.fn<VersionedTemplatesClient['read']>(
      () => new Promise((resolve) => { finishRead = resolve }),
    )
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderCreation(fakeClient({ list, listLifecycle, read, saveDraft, publish }), ID.version)

    expect(await screen.findByText('Abriendo borrador…')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Abriendo borrador…')
    await waitFor(() => expect(read).toHaveBeenCalledExactlyOnceWith(ID.version))
    expect(list).toHaveBeenCalledExactlyOnceWith()
    expect(listLifecycle).not.toHaveBeenCalled()
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()

    await act(async () => {
      finishRead({ ok: true, data: draftVersion() })
    })

    const form = await findDraftCreationForm()
    expect(screen.getByRole('heading', { level: 1, name: 'Editar checklist' })).toBeInTheDocument()
    expect(screen.getByText('Editar borrador')).toBeInTheDocument()
    expect(screen.queryByText('Nueva plantilla')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a checklists' })).toHaveAttribute('href', '/checklists')
    expect(within(form).getByRole('region', { name: 'Datos generales' })).toBeInTheDocument()
    expect(within(form).getByLabelText('Título')).toHaveValue('Montacargas diario')
    expect(within(form).getByLabelText('Área')).toHaveValue('vehicles')
    expect(within(form).getByText('Borrador v2')).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled()
    expect(read).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('saves a draft edit with its exact version and revision and publishes the updated revision', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const,
      data: savedFrom(input),
    }))
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: true,
      data: publishedVersion({ title: 'Montacargas corregido' }),
    })
    const user = setupUser()
    renderCreation(fakeClient({ list, read, saveDraft, publish }), ID.version)

    const form = await findDraftCreationForm()
    fireEvent.change(within(form).getByLabelText('Título'), {
      target: { value: 'Montacargas corregido' },
    })
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))

    expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(saveDraft.mock.calls[0][0]).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.revision,
      title: 'Montacargas corregido',
      area: 'vehicles',
    })
    expect(publish).not.toHaveBeenCalled()
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled()

    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.nextRevision)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
  })

  it('shows a clear missing-draft alert without reading or writing, then opens after a manual refresh', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderCreation(fakeClient({ list, listLifecycle, read, saveDraft, publish }), ID.version)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No encontramos el borrador solicitado en la lista de versiones. Actualiza la lista para reintentar.',
    )
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    expect(listLifecycle).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Actualizar lista' }))
    const form = await findDraftCreationForm()
    expect(within(form).getByLabelText('Título')).toHaveValue('Montacargas diario')
    expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    expect(list).toHaveBeenCalledTimes(2)
    expect(listLifecycle).not.toHaveBeenCalled()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it.each([
    ['published', metadataFromVersion(publishedVersion())],
    ['v1', v1Metadata()],
  ] as const)('shows a clear non-draft alert for a %s row without reading or writing', async (_kind, row) => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [row],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>()
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderCreation(fakeClient({ list, read, saveDraft, publish }), ID.version)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La versión seleccionada no es un borrador editable. Vuelve a checklists y elige otro borrador.',
    )
    expect(read).not.toHaveBeenCalled()
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(1)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('maps draft read failures without editor or writes and re-reads only on manual retry', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: draftVersion() })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderCreation(fakeClient({ list, read, saveDraft, publish }), ID.version)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos leer el borrador seleccionado. Actualiza la lista antes de intentarlo de nuevo.',
    )
    expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(read).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    const form = await findDraftCreationForm()
    expect(within(form).getByLabelText('Título')).toHaveValue('Montacargas diario')
    expect(read).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it.each([
    ['unauthorized', 'No tienes permiso para administrar plantillas versionadas.'],
    ['unsupported', 'La administración de plantillas versionadas no está disponible en este proyecto.'],
  ] as const)('maps draft read %s failures without editor, writes, or automatic retries', async (reason, copy) => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: false, reason,
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderCreation(fakeClient({ list, read, saveDraft, publish }), ID.version)

    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(read).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('detects a stale draft, requires a manual refresh, and reopens the updated draft once', async () => {
    const refreshed = draftVersion({ draftRevision: ID.latestRevision })
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(refreshed)] })
    const read = vi.fn<VersionedTemplatesClient['read']>()
      .mockResolvedValueOnce({ ok: true, data: refreshed })
      .mockResolvedValue({ ok: true, data: refreshed })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderCreation(fakeClient({ list, read, saveDraft, publish }), ID.version)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La lista estaba desactualizada. Actualiza la lista y abre el borrador actualizado.',
    )
    expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()

    const refresh = screen.getByRole('button', { name: 'Actualizar lista' })
    expect(refresh).toBeEnabled()
    await user.click(refresh)

    const form = await findDraftCreationForm()
    expect(within(form).getByLabelText('Título')).toHaveValue('Montacargas diario')
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(list).toHaveBeenCalledTimes(2)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('keeps the synchronous single-flight lock during a pending draft publish', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    let finish: (result: { ok: true; data: VersionedTemplateVersion }) => void = () => {}
    const publish = vi.fn<VersionedTemplatesClient['publish']>(
      () => new Promise((resolve) => { finish = resolve }),
    )
    renderCreation(fakeClient({ list, read, publish }), ID.version)

    const form = await findDraftCreationForm()
    const control = within(form).getByRole('button', { name: 'Publicar versión' })
    await waitFor(() => expect(control).toBeEnabled())
    act(() => {
      control.click()
      control.click()
    })
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(within(form).getByRole('button', { name: 'Publicando…' })).toBeDisabled()
    expect(within(form).getByRole('status')).toHaveTextContent('Publicando versión…')
    expect(within(form).getByLabelText('Título')).toBeDisabled()

    await act(async () => {
      finish({ ok: true, data: publishedVersion() })
    })
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
  })

  it('requires an authoritative list refresh after a stale draft publish without mutating or auto-retrying', async () => {
    const refreshed = draftVersion({
      title: 'Montacargas actualizado',
      draftRevision: ID.latestRevision,
    })
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(refreshed)] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason: 'stale',
    })
    renderCreation(fakeClient({ list, read, saveDraft, publish }), ID.version)

    const form = await findDraftCreationForm()
    await setupUser().click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se publicó la versión y el borrador cambió. Actualizamos la lista; abre el borrador actualizado antes de reintentar.',
    )
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(screen.queryByText('Abriendo borrador…')).not.toBeInTheDocument()
    await Promise.resolve()
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('does not allow a stale draft publish retry until a failed refresh succeeds manually', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason: 'stale',
    })
    const user = setupUser()
    renderCreation(fakeClient({ list, read, publish }), ID.version)

    const form = await findDraftCreationForm()
    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos confirmar el estado actualizado. Actualiza la lista antes de reintentar.',
    )
    expect(publish).toHaveBeenCalledTimes(1)
    expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(within(form).getByLabelText('Título')).toBeDisabled()
    fireEvent.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(publish).toHaveBeenCalledTimes(1)

    await user.click(within(form).getByRole('button', { name: 'Actualizar lista' }))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    expect(await screen.findByText(
      'No se publicó la versión: cambió el borrador o ya no estaba vigente. La lista ya está actualizada; puedes reintentar manualmente.',
    )).toBeInTheDocument()
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    expect(within(form).getByLabelText('Título')).toBeEnabled()
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('confirms an ambiguous draft publish only through the authoritative published list row without a second POST', async () => {
    const published = publishedVersion()
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(published)] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason: 'unconfirmed',
    })
    const user = setupUser()
    renderCreation(fakeClient({ list, read, publish }), ID.version)

    const form = await findDraftCreationForm()
    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
    expect(screen.queryByText(
      'La versión seleccionada no es un borrador editable. Vuelve a checklists y elige otro borrador.',
    )).not.toBeInTheDocument()
  })

  it('reports a draft conflict after ambiguous refresh while keeping the editor, then allows only a manual retry', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: publishedVersion() })
    const user = setupUser()
    renderCreation(fakeClient({ list, read, publish }), ID.version)

    const form = await findDraftCreationForm()
    await user.click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText(
      'No pudimos confirmar la publicación; la versión sigue como borrador. Actualizamos la lista; puedes reintentar manualmente.',
    )).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Editar checklist' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()
    await Promise.resolve()
    expect(publish).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(publish).toHaveBeenNthCalledWith(2, ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('never claims success when an ambiguous draft publish cannot refresh the list', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason: 'unconfirmed',
    })
    renderCreation(fakeClient({ list, read, publish }), ID.version)

    const form = await findDraftCreationForm()
    await setupUser().click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos confirmar la publicación ni actualizar la lista. Actualiza la lista antes de reintentar.',
    )
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
  })

  it.each([
    ['unauthorized', 'No tienes permiso para publicar plantillas versionadas.'],
    ['invalid', 'El servidor rechazó los datos de la versión. Revisa la configuración antes de intentar publicar.'],
    ['unsupported', 'La publicación versionada no está disponible para esta versión.'],
  ] as const)('maps draft publish %s failures truthfully without refresh or retry', async (reason, copy) => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason,
    })
    renderCreation(fakeClient({ list, read, publish }), ID.version)

    const form = await findDraftCreationForm()
    await setupUser().click(within(form).getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Editar checklist' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()
  })
})

describe('VersionedTemplateCreation draft deletion', () => {
  it('shows Eliminar borrador in the draft header only while an editable draft is loaded', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const view = renderCreation(fakeClient({ list, read }), ID.version)

    await findDraftCreationForm()
    const heading = screen.getByRole('heading', { level: 1, name: 'Editar checklist' })
    const header = heading.closest('header')
    if (!header) throw new Error('Expected the draft edit header.')
    expect(header).toHaveClass('flex', 'flex-col', 'sm:flex-row', 'sm:items-start', 'sm:justify-between')
    const trigger = within(header).getByRole('button', { name: 'Eliminar borrador' })
    expect(trigger).toBeEnabled()
    expect(trigger).toHaveClass('p-button-outlined', 'p-button-danger', 'min-h-11', 'w-full', 'sm:w-auto')
    expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    view.unmount()

    const newList = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const newView = renderCreation(fakeClient({ list: newList }))
    await findCreationForm()
    expect(screen.queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument()
    newView.unmount()

    const missingList = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const missingRead = vi.fn<VersionedTemplatesClient['read']>()
    const missingView = renderCreation(fakeClient({ list: missingList, read: missingRead }), ID.version)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No encontramos el borrador solicitado en la lista de versiones. Actualiza la lista para reintentar.',
    )
    expect(missingRead).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument()
    missingView.unmount()
  })

  it('confirms deletion through an accessible alertdialog, cancels with Cancel and Escape without writes, then deletes once and replaces to /checklists', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    let finishDelete: (result: {
      ok: true; data: { templateId: string; versionId: string; templateRemoved: boolean }
    }) => void = () => {}
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>(
      () => new Promise((resolve) => { finishDelete = resolve }),
    )
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderCreationWithHistory(fakeClient({ list, read, deleteDraft, saveDraft, publish }), ID.version)

    const form = await findDraftCreationForm()
    const trigger = screen.getByRole('button', { name: 'Eliminar borrador' })
    await user.click(trigger)
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Eliminar borrador «Montacargas diario» · v2',
    })
    expect(within(dialog).getByText(
      'Se eliminará definitivamente el borrador v2 de «Montacargas diario». Esta acción no se puede deshacer y solo afecta a este borrador: las demás versiones, las asignaciones y el historial se conservan. Si no quedan otras versiones, también se retira la plantilla vacía.',
    )).toBeInTheDocument()
    expect(deleteDraft).not.toHaveBeenCalled()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(within(form).getByLabelText('Título')).toBeDisabled()

    const cancel = within(dialog).getByRole('button', { name: 'Cancelar' })
    await waitFor(() => expect(cancel).toHaveFocus())
    await user.click(cancel)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(deleteDraft).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toHaveFocus())
    expect(within(form).getByLabelText('Título')).toBeEnabled()

    const retryTrigger = screen.getByRole('button', { name: 'Eliminar borrador' })
    await user.click(retryTrigger)
    const second = await screen.findByRole('alertdialog', {
      name: 'Eliminar borrador «Montacargas diario» · v2',
    })
    await waitFor(() => expect(within(second).getByRole('button', { name: 'Cancelar' })).toHaveFocus())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(deleteDraft).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toHaveFocus())

    await user.click(screen.getByRole('button', { name: 'Eliminar borrador' }))
    const third = await screen.findByRole('alertdialog', {
      name: 'Eliminar borrador «Montacargas diario» · v2',
    })
    const confirm = within(third).getByRole('button', { name: 'Confirmar eliminación' })
    act(() => {
      confirm.click()
      confirm.click()
    })
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(within(third).getByRole('status')).toHaveTextContent('Eliminando borrador…')
    expect(within(third).getByRole('button', { name: 'Confirmar eliminación' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(screen.getByRole('form', { name: 'Editar checklist' })).toBeInTheDocument()
    expect(screen.queryByText('/checklists REPLACE')).not.toBeInTheDocument()

    await act(async () => {
      finishDelete({
        ok: true,
        data: { templateId: ID.template, versionId: ID.version, templateRemoved: false },
      })
    })
    expect(await screen.findByText('/checklists REPLACE')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Editar checklist' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['referenced', 'No se eliminó el borrador v2 de «Montacargas diario»: tiene asignaciones o inspecciones asociadas y no se puede borrar.'],
    ['unauthorized', 'No tienes permiso para administrar plantillas versionadas.'],
  ] as const)('keeps the draft editor on %s deletion failure without navigation or retry', async (reason, copy) => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValue({ ok: false, reason })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderCreationWithHistory(fakeClient({ list, read, deleteDraft, saveDraft, publish }), ID.version)

    const form = await findDraftCreationForm()
    const trigger = screen.getByRole('button', { name: 'Eliminar borrador' })
    await user.click(trigger)
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Eliminar borrador «Montacargas diario» · v2',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('form', { name: 'Editar checklist' })).toBeInTheDocument()
    expect(within(form).getByLabelText('Título')).toHaveValue('Montacargas diario')
    expect(within(form).getByLabelText('Título')).toBeEnabled()
    expect(screen.queryByText('/checklists REPLACE')).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeEnabled()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('reconciles a stale delete while keeping the editor, then deletes only after a fresh confirmation with the updated revision', async () => {
    const updated = metadataFromVersion(draftVersion({ draftRevision: ID.latestRevision }))
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(draftVersion())] })
      .mockResolvedValueOnce({ ok: true, data: [updated] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValueOnce({ ok: false, reason: 'stale' })
      .mockResolvedValueOnce({
        ok: true,
        data: { templateId: ID.template, versionId: ID.version, templateRemoved: false },
      })
    const user = setupUser()
    renderCreationWithHistory(fakeClient({ list, read, deleteDraft }), ID.version)

    const form = await findDraftCreationForm()
    await user.click(screen.getByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Confirmar eliminación',
    }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se eliminó el borrador porque cambió o la lista estaba desactualizada. Actualizamos la lista; revisa el estado actual antes de volver a intentar.',
    )
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('form', { name: 'Editar checklist' })).toBeInTheDocument()
    expect(within(form).getByLabelText('Título')).toHaveValue('Montacargas diario')
    expect(screen.queryByText('/checklists REPLACE')).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeEnabled())
    await Promise.resolve()
    expect(deleteDraft).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Eliminar borrador' }))
    const fresh = await screen.findByRole('alertdialog', {
      name: 'Eliminar borrador «Montacargas diario» · v2',
    })
    await user.click(within(fresh).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText('/checklists REPLACE')).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledTimes(2)
    expect(deleteDraft).toHaveBeenNthCalledWith(2, ID.template, ID.version, ID.latestRevision)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('deletes with the revision saved from the editor instead of the stale loaded revision', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadataFromVersion(draftVersion())],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const,
      data: savedFrom(input),
    }))
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>().mockResolvedValue({
      ok: true,
      data: { templateId: ID.template, versionId: ID.version, templateRemoved: false },
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderCreationWithHistory(fakeClient({ list, read, saveDraft, deleteDraft, publish }), ID.version)

    const form = await findDraftCreationForm()
    fireEvent.change(within(form).getByLabelText('Título'), {
      target: { value: 'Montacargas corregido' },
    })
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(saveDraft.mock.calls[0][0]).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.revision,
      title: 'Montacargas corregido',
    })
    expect(list).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Eliminar borrador' }))
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Eliminar borrador «Montacargas corregido» · v2',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.nextRevision)
    expect(await screen.findByText('/checklists REPLACE')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(publish).not.toHaveBeenCalled()
  })
})
