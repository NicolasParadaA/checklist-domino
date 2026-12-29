import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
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

function renderCreation(client: VersionedTemplatesClient) {
  return render(
    <MemoryRouter initialEntries={['/checklists/nueva']}>
      <Routes>
        <Route path="/checklists/nueva" element={<VersionedTemplateCreation client={client} />} />
        <Route path="/checklists" element={<p>Biblioteca de checklists</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function findCreationForm() {
  return screen.findByRole('form', { name: 'Crear checklist' })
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
})
