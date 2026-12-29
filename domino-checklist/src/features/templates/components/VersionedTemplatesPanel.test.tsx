import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  SaveVersionedTemplateDraftInput,
  VersionedTemplateLifecycleMetadata,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
} from '../api/versionedTemplatesClient'
import type { VersionedAnswerDefinition } from '../model/versionedAnswerModel'
import { VersionedTemplatesPanel } from '../index'

const ID = {
  d1: '10000000-0000-4000-8000-000000000001',
  d2: '10000000-0000-4000-8000-000000000002',
  d3: '10000000-0000-4000-8000-000000000003',
  q1: '20000000-0000-4000-8000-000000000001',
  version: '50000000-0000-4000-8000-000000000001',
  otherVersion: '50000000-0000-4000-8000-000000000002',
  thirdVersion: '50000000-0000-4000-8000-000000000003',
  fourthVersion: '50000000-0000-4000-8000-000000000004',
  template: '60000000-0000-4000-8000-000000000001',
  otherTemplate: '60000000-0000-4000-8000-000000000002',
  thirdTemplate: '60000000-0000-4000-8000-000000000003',
  fourthTemplate: '60000000-0000-4000-8000-000000000004',
  revision: '70000000-0000-4000-8000-000000000001',
  nextRevision: '90000000-0000-4000-8000-000000000001',
  latestRevision: '90000000-0000-4000-8000-000000000002',
  publishedAt: '2026-12-09T10:00:00.000Z',
  archivedAt: '2026-12-10T12:00:00.000Z',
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

function metadataFromVersion(
  version: VersionedTemplateVersion,
  archivedAt: string | null = null,
): VersionedTemplateLifecycleMetadata {
  return {
    id: version.id,
    templateId: version.templateId,
    version: version.version,
    title: version.title,
    area: version.area,
    publishedAt: version.publishedAt,
    answerSchema: 2,
    draftRevision: version.publishedAt === null ? version.draftRevision : null,
    archivedAt,
  }
}

function metadata(overrides: Partial<VersionedTemplateLifecycleMetadata> = {}): VersionedTemplateLifecycleMetadata {
  return {
    id: ID.version,
    templateId: ID.template,
    version: 2,
    title: 'Montacargas diario',
    area: 'vehicles',
    publishedAt: null,
    answerSchema: 2,
    draftRevision: ID.revision,
    archivedAt: null,
    ...overrides,
  }
}

function v1Metadata(overrides: Partial<VersionedTemplateLifecycleMetadata> = {}): VersionedTemplateLifecycleMetadata {
  return {
    id: ID.otherVersion,
    templateId: ID.otherTemplate,
    version: 1,
    title: 'Checklist legado',
    area: 'premises',
    publishedAt: null,
    answerSchema: 1,
    draftRevision: null,
    archivedAt: null,
    ...overrides,
  }
}

function savedFrom(
  input: SaveVersionedTemplateDraftInput,
  overrides: Partial<VersionedTemplateVersion> = {},
): VersionedTemplateVersion {
  return {
    id: input.templateId === null ? ID.version : input.expectedVersionId,
    templateId: input.templateId ?? ID.template,
    version: input.templateId === null ? 1 : 2,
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
  const list = overrides.list
    ?? vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
  const listLifecycle = overrides.listLifecycle
    ?? (list as unknown as VersionedTemplatesClient['listLifecycle'])
  return {
    list,
    listLifecycle,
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

function panelTree(client: VersionedTemplatesClient) {
  return (
    <MemoryRouter initialEntries={['/checklists']}>
      <Routes>
        <Route path="/checklists" element={<VersionedTemplatesPanel client={client} />} />
        <Route path="/checklists/nueva" element={<p>Pantalla de creación</p>} />
      </Routes>
    </MemoryRouter>
  )
}

function renderPanel(client: VersionedTemplatesClient) {
  return render(panelTree(client))
}

async function openDraft(client: VersionedTemplatesClient) {
  renderPanel(client)
  const edit = await screen.findByRole('button', { name: 'Editar borrador' })
  await setupUser().click(edit)
  await screen.findByRole('form', { name: 'Borrador de checklist versionada' })
}

describe('VersionedTemplatesPanel discovery', () => {
  it('lists mixed v1 and v2 metadata in server order with explicit schema and state', async () => {
    const rows = [
      v1Metadata(),
      metadata({
        id: ID.version, templateId: ID.template, version: 4, title: 'Publicada v2',
        publishedAt: ID.publishedAt, draftRevision: null,
      }),
      metadata({
        id: ID.thirdVersion, templateId: ID.thirdTemplate, version: 3, title: 'Borrador v2',
      }),
      v1Metadata({
        id: ID.fourthVersion, templateId: ID.fourthTemplate, version: 1, title: 'Publicada v1',
        publishedAt: ID.publishedAt,
      }),
    ]
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: rows })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: null })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderPanel(fakeClient({ list, read, saveDraft, publish }))

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(4)
    expect(items.map((item) => within(item).getByRole('heading', { level: 3 }).textContent))
      .toEqual(['Checklist legado', 'Publicada v2', 'Borrador v2', 'Publicada v1'])

    expect(items[0]).toHaveTextContent('Esquema v1')
    expect(items[0]).toHaveTextContent('Borrador v1 (solo lectura)')
    expect(within(items[0]).queryByRole('button')).not.toBeInTheDocument()
    expect(items[1]).toHaveTextContent('Esquema v2')
    expect(items[1]).toHaveTextContent('Publicada')
    expect(items[1]).not.toHaveTextContent('Borrador')
    expect(within(items[1]).queryByRole('button')).not.toBeInTheDocument()
    expect(items[2]).toHaveTextContent('Esquema v2')
    expect(items[2]).toHaveTextContent('Borrador')
    expect(within(items[2]).getByRole('button', { name: 'Editar borrador' })).toBeEnabled()
    expect(items[3]).toHaveTextContent('Esquema v1')
    expect(items[3]).toHaveTextContent('Publicada (solo lectura)')
    expect(within(items[3]).queryByRole('button')).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('shows v1 entries read-only and never exposes edits or v2 publication to them', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [
        v1Metadata(),
        v1Metadata({
          id: ID.fourthVersion, templateId: ID.fourthTemplate, title: 'Legado publicado',
          publishedAt: ID.publishedAt,
        }),
      ],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: null })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderPanel(fakeClient({ list, read, saveDraft, publish }))

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    for (const item of items) {
      expect(item).toHaveTextContent('Esquema v1')
      expect(item).toHaveTextContent('solo lectura')
      expect(within(item).queryByRole('button')).not.toBeInTheDocument()
    }
    expect(screen.queryByText('Esquema v2')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar borrador' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
    expect(read).not.toHaveBeenCalled()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('reports an unreadable draft without opening the editor or exposing publish', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadata()],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: false, reason: 'unconfirmed',
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderPanel(fakeClient({ list, read, saveDraft, publish }))

    await setupUser().click(await screen.findByRole('button', { name: 'Editar borrador' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos leer el borrador seleccionado. Actualiza la lista antes de intentarlo de nuevo.',
    )
    expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it.each([
    ['unauthorized', 'No tienes permiso para administrar plantillas versionadas.'],
    ['unconfirmed', 'No pudimos cargar las versiones de checklist. Actualiza la lista para reintentar.'],
  ] as const)('shows a truthful list %s error instead of an empty state', async (reason, copy) => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: false, reason })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    renderPanel(fakeClient({ list, saveDraft, publish }))

    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    expect(screen.queryByText('No hay versiones de checklist registradas.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '+ Nueva plantilla' })).toBeDisabled()
    expect(list).toHaveBeenCalledTimes(1)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })
})

describe('VersionedTemplatesPanel editor and publish flow', () => {
  it('shows a visible + Nueva plantilla button that opens the dedicated creation route without an inline editor', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
    const user = setupUser()
    renderPanel(fakeClient({ list, saveDraft, publish }))

    expect(await screen.findByText('No hay versiones de checklist registradas.')).toBeInTheDocument()
    const create = screen.getByRole('button', { name: '+ Nueva plantilla' })
    expect(create).toBeEnabled()
    expect(create).toHaveTextContent('+ Nueva plantilla')
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()

    await user.click(create)
    expect(await screen.findByText('Pantalla de creación')).toBeInTheDocument()
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })

  it('edits an existing v2 draft, publishes it once with its exact revision and updates the mixed list', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadata()],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: true,
      data: publishedVersion(),
    })
    const user = setupUser()
    renderPanel(fakeClient({ list, read, saveDraft, publish }))

    await screen.findByRole('listitem')
    await user.click(screen.getByRole('button', { name: 'Editar borrador' }))
    expect(await screen.findByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    expect(screen.getByLabelText('Título')).toHaveValue('Montacargas diario')
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('Esquema v2')
    expect(item).toHaveTextContent('Publicada')
    expect(within(item).queryByRole('button')).not.toBeInTheDocument()
  })

  it('keeps the synchronous single-flight lock during a pending publish', async () => {
    const draft = draftVersion()
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [metadata()] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: draft })
    let finish: (result: { ok: true; data: VersionedTemplateVersion }) => void = () => {}
    const publish = vi.fn<VersionedTemplatesClient['publish']>(
      () => new Promise((resolve) => { finish = resolve }),
    )
    await openDraft(fakeClient({ list, read, publish }))

    const control = screen.getByRole('button', { name: 'Publicar versión' })
    act(() => {
      control.click()
      control.click()
    })
    expect(publish).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Publicando…' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Publicando versión…')
    expect(screen.getByLabelText('Título')).toBeDisabled()

    await act(async () => {
      finish({ ok: true, data: publishedVersion() })
    })
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('requires an authoritative list refresh after a stale publish without mutating or auto-retrying', async () => {
    const refreshed = draftVersion({
      title: 'Montacargas actualizado',
      draftRevision: ID.latestRevision,
    })
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: true, data: [metadataFromVersion(refreshed)] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({ ok: false, reason: 'stale' })
    await openDraft(fakeClient({ list, read, saveDraft, publish }))

    await setupUser().click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se publicó la versión y el borrador cambió. Actualizamos la lista; abre el borrador actualizado antes de reintentar.',
    )
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()
    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('Montacargas actualizado')
    expect(item).toHaveTextContent('Borrador')
    expect(within(item).getByRole('button', { name: 'Editar borrador' })).toBeEnabled()
    await Promise.resolve()
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('does not allow a stale retry until a failed authoritative refresh succeeds manually', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({ ok: false, reason: 'stale' })
    const user = setupUser()
    await openDraft(fakeClient({ list, read, publish }))

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos confirmar el estado actualizado. Actualiza la lista antes de reintentar.',
    )
    expect(publish).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(screen.getByLabelText('Título')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(publish).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Actualizar lista' }))
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    expect(screen.getByLabelText('Título')).toBeEnabled()
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('confirms an ambiguous publish only through the authoritative published list row without a second POST', async () => {
    const published = metadataFromVersion(publishedVersion())
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: true, data: [published] })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason: 'unconfirmed',
    })
    const user = setupUser()
    await openDraft(fakeClient({ list, read, publish }))

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()
    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('Publicada')
    expect(within(item).queryByRole('button')).not.toBeInTheDocument()
  })

  it('reports conflict after ambiguous refresh while keeping the draft, then allows only a manual retry', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadata()],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: publishedVersion() })
    const user = setupUser()
    await openDraft(fakeClient({ list, read, publish }))

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText(
      'No pudimos confirmar la publicación; la versión sigue como borrador. Actualizamos la lista; puedes reintentar manualmente.',
    )).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()
    await Promise.resolve()
    expect(publish).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(publish).toHaveBeenNthCalledWith(2, ID.template, ID.version, ID.revision)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('never claims success when an ambiguous publish cannot refresh the list', async () => {
    const list = vi.fn<VersionedTemplatesClient['list']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: false, reason: 'unconfirmed',
    })
    await openDraft(fakeClient({ list, read, publish }))

    await setupUser().click(screen.getByRole('button', { name: 'Publicar versión' }))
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
  ] as const)('maps publish %s failures truthfully without refresh or retry', async (reason, copy) => {
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({
      ok: true,
      data: [metadata()],
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true,
      data: draftVersion(),
    })
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({ ok: false, reason })
    await openDraft(fakeClient({ list, read, publish }))

    await setupUser().click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(list).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/Versión v2 publicada/)).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()
  })
})

describe('VersionedTemplatesPanel lifecycle actions', () => {
  function region(name: string) {
    return screen.getByRole('region', { name })
  }

  function rowContaining(name: string, text: string) {
    const row = within(region(name)).getAllByRole('listitem')
      .find((item) => within(item).queryByText(text) !== null)
    if (!row) throw new Error(`No row containing ${text}`)
    return row
  }

  it('shows Archivar checklist once per active published template and Eliminar borrador only on v2 drafts', async () => {
    const rows = [
      metadata({
        id: ID.version, templateId: ID.template, version: 3,
        title: 'Montacargas diario', publishedAt: ID.publishedAt, draftRevision: null,
      }),
      metadata({
        id: ID.otherVersion, templateId: ID.template, version: 2,
        title: 'Montacargas diario', draftRevision: ID.revision,
      }),
      v1Metadata({
        id: ID.thirdVersion, templateId: ID.otherTemplate, version: 1,
        title: 'Checklist legado', publishedAt: ID.publishedAt,
      }),
      metadata({
        id: ID.fourthVersion, templateId: ID.thirdTemplate, version: 2,
        title: 'Solo borrador', draftRevision: ID.revision,
      }),
      v1Metadata({
        id: '50000000-0000-4000-8000-000000000005',
        templateId: '60000000-0000-4000-8000-000000000005',
        version: 1, title: 'Borrador v1 legado',
      }),
    ]
    const list = vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: rows })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValue({ ok: true, data: rows })
    renderPanel(fakeClient({ list, listLifecycle }))

    await screen.findByRole('heading', { level: 2, name: 'Montacargas diario' })
    expect(listLifecycle).toHaveBeenCalledTimes(1)
    expect(list).not.toHaveBeenCalled()
    expect(screen.getAllByRole('button', { name: 'Archivar checklist' })).toHaveLength(2)
    expect(screen.getByRole('checkbox', { name: 'Ver archivadas' })).not.toBeChecked()

    const montacargas = region('Montacargas diario')
    expect(within(montacargas).getAllByRole('button', { name: 'Archivar checklist' })).toHaveLength(1)
    expect(within(montacargas).getAllByRole('button', { name: 'Eliminar borrador' })).toHaveLength(1)
    expect(within(rowContaining('Montacargas diario', 'Borrador'))
      .getByRole('button', { name: 'Eliminar borrador' })).toBeEnabled()
    expect(within(rowContaining('Montacargas diario', 'Publicada'))
      .queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument()

    const legado = region('Checklist legado')
    expect(within(legado).getByRole('button', { name: 'Archivar checklist' })).toBeEnabled()
    expect(within(legado).queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument()
    expect(within(legado).queryByRole('button', { name: 'Editar borrador' })).not.toBeInTheDocument()

    const solo = region('Solo borrador')
    expect(within(solo).queryByRole('button', { name: 'Archivar checklist' })).not.toBeInTheDocument()
    expect(within(solo).getByRole('button', { name: 'Eliminar borrador' })).toBeEnabled()
    expect(within(solo).getByRole('button', { name: 'Editar borrador' })).toBeEnabled()

    const v1Draft = region('Borrador v1 legado')
    expect(within(v1Draft).queryByRole('button', { name: 'Archivar checklist' })).not.toBeInTheDocument()
    expect(within(v1Draft).queryByRole('button', { name: 'Eliminar borrador' })).not.toBeInTheDocument()
    expect(within(v1Draft).queryByRole('button', { name: 'Editar borrador' })).not.toBeInTheDocument()
  })

  it('opens an accessible archive confirmation without writing, supports cancel and Escape, and restores focus', async () => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true,
      data: [metadata({ publishedAt: ID.publishedAt, draftRevision: null })],
    })
    const archive = vi.fn<VersionedTemplatesClient['archive']>()
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, archive }))

    const trigger = await screen.findByRole('button', { name: 'Archivar checklist' })
    await user.click(trigger)
    const dialog = await screen.findByRole('alertdialog', { name: 'Archivar checklist «Montacargas diario»' })
    expect(archive).not.toHaveBeenCalled()
    expect(within(dialog).getByText(/Todas sus versiones dejarán de ofrecerse para nuevas asignaciones/)).toBeInTheDocument()
    expect(within(dialog).getByText(/asignaciones existentes y el historial de inspecciones se conservan/)).toBeInTheDocument()
    const cancel = within(dialog).getByRole('button', { name: 'Cancelar' })
    await waitFor(() => expect(cancel).toHaveFocus())
    await user.click(cancel)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(archive).not.toHaveBeenCalled()
    await waitFor(() => expect(trigger).toHaveFocus())

    await user.click(trigger)
    const second = await screen.findByRole('alertdialog', { name: 'Archivar checklist «Montacargas diario»' })
    await waitFor(() => expect(within(second).getByRole('button', { name: 'Cancelar' })).toHaveFocus())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(archive).not.toHaveBeenCalled()
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('sends one archive only after confirmation, then shows archived state behind Ver archivadas', async () => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true,
      data: [metadata({ publishedAt: ID.publishedAt, draftRevision: null })],
    })
    let finish: (result: { ok: true; data: { templateId: string; archivedAt: string } }) => void = () => {}
    const archive = vi.fn<VersionedTemplatesClient['archive']>(() => new Promise((resolve) => { finish = resolve }))
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, archive }))

    await user.click(await screen.findByRole('button', { name: 'Archivar checklist' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Archivar checklist «Montacargas diario»' })
    const confirm = within(dialog).getByRole('button', { name: 'Confirmar archivado' })
    act(() => {
      confirm.click()
      confirm.click()
    })
    expect(archive).toHaveBeenCalledExactlyOnceWith(ID.template)
    expect(within(dialog).getByRole('status')).toHaveTextContent('Archivando checklist…')
    expect(within(dialog).getByRole('button', { name: 'Confirmar archivado' })).toBeDisabled()
    expect(screen.queryByText('Archivada')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeDisabled()

    await act(async () => {
      finish({ ok: true, data: { templateId: ID.template, archivedAt: ID.archivedAt } })
    })
    expect(await screen.findByText(
      'Checklist «Montacargas diario» archivada. Todas sus versiones dejaron de ofrecerse para nuevas asignaciones; las asignaciones existentes y el historial se conservan.',
    )).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Plantillas versionadas' })).toHaveFocus())
    expect(screen.queryByRole('region', { name: 'Montacargas diario' })).not.toBeInTheDocument()
    expect(screen.getByText(
      'No hay checklists activas. Activa «Ver archivadas» para consultar las archivadas.',
    )).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: 'Ver archivadas' }))
    const archived = await screen.findByRole('region', { name: 'Montacargas diario' })
    expect(within(archived).getByText('Archivada')).toBeInTheDocument()
    expect(within(archived).getByText(/no se ofrece para nuevas asignaciones/)).toBeInTheDocument()
    expect(within(archived).queryByRole('button', { name: 'Archivar checklist' })).not.toBeInTheDocument()
    expect(archive).toHaveBeenCalledTimes(1)
  })

  it('sends one delete only after confirmation without optimistic disappearance and reports a removed template', async () => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true,
      data: [metadata()],
    })
    let finish: (result: {
      ok: true; data: { templateId: string; versionId: string; templateRemoved: boolean }
    }) => void = () => {}
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>(
      () => new Promise((resolve) => { finish = resolve }),
    )
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    const trigger = await screen.findByRole('button', { name: 'Eliminar borrador' })
    await user.click(trigger)
    const dialog = await screen.findByRole('alertdialog', { name: 'Eliminar borrador «Montacargas diario» · v2' })
    expect(deleteDraft).not.toHaveBeenCalled()
    expect(within(dialog).getByText(/Se eliminará definitivamente el borrador v2 de «Montacargas diario»/)).toBeInTheDocument()
    expect(within(dialog).getByText(/solo afecta a este borrador/)).toBeInTheDocument()
    const cancel = within(dialog).getByRole('button', { name: 'Cancelar' })
    await waitFor(() => expect(cancel).toHaveFocus())
    await user.click(cancel)
    expect(deleteDraft).not.toHaveBeenCalled()
    await waitFor(() => expect(trigger).toHaveFocus())

    await user.click(trigger)
    const second = await screen.findByRole('alertdialog', { name: 'Eliminar borrador «Montacargas diario» · v2' })
    const confirm = within(second).getByRole('button', { name: 'Confirmar eliminación' })
    act(() => {
      confirm.click()
      confirm.click()
    })
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(within(second).getByRole('status')).toHaveTextContent('Eliminando borrador…')
    expect(screen.getByRole('heading', { level: 3, name: 'Montacargas diario' })).toBeInTheDocument()

    await act(async () => {
      finish({ ok: true, data: { templateId: ID.template, versionId: ID.version, templateRemoved: true } })
    })
    expect(await screen.findByText(
      'Borrador v2 de «Montacargas diario» eliminado definitivamente. La plantilla no tenía otras versiones y también se retiró.',
    )).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: 'Montacargas diario' })).not.toBeInTheDocument()
    expect(screen.getByText('No hay versiones de checklist registradas.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Plantillas versionadas' })).toHaveFocus())
    expect(deleteDraft).toHaveBeenCalledTimes(1)
  })

  it('keeps sibling versions after deleting a draft when the template root remains', async () => {
    const rows = [
      metadata({ id: ID.version, templateId: ID.template, version: 2, draftRevision: ID.revision }),
      metadata({
        id: ID.otherVersion, templateId: ID.template, version: 1,
        publishedAt: ID.publishedAt, draftRevision: null,
      }),
    ]
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValue({ ok: true, data: rows })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValue({ ok: true, data: { templateId: ID.template, versionId: ID.version, templateRemoved: false } })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText('Borrador v2 de «Montacargas diario» eliminado definitivamente.'))
      .toBeInTheDocument()
    expect(within(region('Montacargas diario')).getAllByRole('listitem')).toHaveLength(1)
    expect(within(region('Montacargas diario')).getByText('Publicada')).toBeInTheDocument()
    expect(within(region('Montacargas diario')).queryByRole('button', { name: 'Eliminar borrador' }))
      .not.toBeInTheDocument()
    expect(within(region('Montacargas diario')).getByRole('button', { name: 'Archivar checklist' }))
      .toBeEnabled()
    expect(listLifecycle).toHaveBeenCalledTimes(1)
  })

  it('keeps archived draft maintenance and preserves archived status after save and publish', async () => {
    const rows = [
      metadata({ title: 'Montacargas diario', archivedAt: ID.archivedAt }),
      v1Metadata({
        id: ID.otherVersion, templateId: ID.otherTemplate, title: 'Checklist legado',
        publishedAt: ID.publishedAt, archivedAt: ID.archivedAt,
      }),
    ]
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValue({ ok: true, data: rows })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true, data: draftVersion({ draftRevision: ID.revision }),
    })
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input, { draftRevision: ID.latestRevision }),
    }))
    const publish = vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({
      ok: true, data: publishedVersion(),
    })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, read, saveDraft, publish }))

    expect(await screen.findByText(
      'No hay checklists activas. Activa «Ver archivadas» para consultar las archivadas.',
    )).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Ver archivadas' }))
    const archived = region('Montacargas diario')
    expect(within(archived).getByText('Archivada')).toBeInTheDocument()
    expect(within(archived).getByRole('button', { name: 'Eliminar borrador' })).toBeEnabled()
    expect(within(archived).getByRole('button', { name: 'Editar borrador' })).toBeEnabled()

    await user.click(within(archived).getByRole('button', { name: 'Editar borrador' }))
    expect(await screen.findByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(screen.getByText('Cierra el editor para archivar checklists o eliminar borradores.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(within(region('Montacargas diario')).getByText('Archivada')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.latestRevision)
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()
    expect(within(region('Montacargas diario')).getByText('Archivada')).toBeInTheDocument()
    expect(within(region('Montacargas diario')).queryByRole('button', { name: 'Archivar checklist' }))
      .not.toBeInTheDocument()
    expect(within(region('Montacargas diario')).queryByRole('button', { name: 'Eliminar borrador' }))
      .not.toBeInTheDocument()
  })

  it('reconciles a stale delete with the authoritative list and requires a fresh confirmation with the current revision', async () => {
    const updated = metadata({ draftRevision: ID.latestRevision })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: true, data: [updated] })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValueOnce({ ok: false, reason: 'stale' })
      .mockResolvedValueOnce({ ok: true, data: { templateId: ID.template, versionId: ID.version, templateRemoved: true } })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText(
      'No se eliminó el borrador porque cambió o la lista estaba desactualizada. Actualizamos la lista; revisa el estado actual antes de volver a intentar.',
    )).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(listLifecycle).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Montacargas diario' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Eliminar borrador' }))
    const fresh = await screen.findByRole('alertdialog', { name: 'Eliminar borrador «Montacargas diario» · v2' })
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    await user.click(within(fresh).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText(
      'Borrador v2 de «Montacargas diario» eliminado definitivamente. La plantilla no tenía otras versiones y también se retiró.',
    )).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenNthCalledWith(2, ID.template, ID.version, ID.latestRevision)
    expect(listLifecycle).toHaveBeenCalledTimes(2)
  })

  it('reconciles a removed stale draft from the authoritative list without a second POST', async () => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: true, data: [] })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValue({ ok: false, reason: 'stale' })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText(
      'No se eliminó el borrador: ya no aparece en la lista actualizada. Revisa el estado actual.',
    )).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    expect(listLifecycle).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('heading', { level: 3, name: 'Montacargas diario' })).not.toBeInTheDocument()
    expect(screen.getByText('No hay versiones de checklist registradas.')).toBeInTheDocument()
  })

  it('blocks a second destructive attempt after an uncertain delete until a successful refresh and fresh confirmation', async () => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata()] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: [metadata({ draftRevision: ID.latestRevision })] })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: { templateId: ID.template, versionId: ID.version, templateRemoved: true } })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText(
      'No pudimos confirmar la eliminación ni actualizar la lista. Actualiza la lista antes de reintentar; no se reintentará automáticamente.',
    )).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    expect(listLifecycle).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('heading', { level: 3, name: 'Montacargas diario' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Editar borrador' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '+ Nueva plantilla' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Actualizar lista' })).toBeEnabled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Actualizar lista' }))
    await waitFor(() => expect(listLifecycle).toHaveBeenCalledTimes(3))
    expect(await screen.findByText(
      'No pudimos confirmar la eliminación y el borrador cambió. Actualizamos la lista; revisa el estado actual antes de volver a intentar.',
    )).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeEnabled()
    expect(deleteDraft).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Eliminar borrador' }))
    const fresh = await screen.findByRole('alertdialog')
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    await user.click(within(fresh).getByRole('button', { name: 'Confirmar eliminación' }))
    await waitFor(() => expect(deleteDraft).toHaveBeenCalledTimes(2))
    expect(deleteDraft).toHaveBeenNthCalledWith(2, ID.template, ID.version, ID.latestRevision)
    expect(await screen.findByText(
      'Borrador v2 de «Montacargas diario» eliminado definitivamente. La plantilla no tenía otras versiones y también se retiró.',
    )).toBeInTheDocument()
  })

  it('confirms an uncertain archive only through the authoritative archived list row without a second POST', async () => {
    const archivedRow = metadata({
      publishedAt: ID.publishedAt, draftRevision: null, archivedAt: ID.archivedAt,
    })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValueOnce({ ok: true, data: [metadata({ publishedAt: ID.publishedAt, draftRevision: null })] })
      .mockResolvedValueOnce({ ok: true, data: [archivedRow] })
    const archive = vi.fn<VersionedTemplatesClient['archive']>()
      .mockResolvedValue({ ok: false, reason: 'unconfirmed' })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, archive }))

    await user.click(await screen.findByRole('button', { name: 'Archivar checklist' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar archivado' }))
    expect(await screen.findByText(
      'No pudimos confirmar el archivado, pero la checklist figura como archivada en la lista actualizada.',
    )).toBeInTheDocument()
    expect(archive).toHaveBeenCalledTimes(1)
    expect(listLifecycle).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Ver archivadas' }))
    expect(within(region('Montacargas diario')).getByText('Archivada')).toBeInTheDocument()
  })

  it('blocks archive retry after failed authoritative read-back until refresh and fresh confirmation', async () => {
    const active = metadata({ publishedAt: ID.publishedAt, draftRevision: null })
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>()
      .mockResolvedValueOnce({ ok: true, data: [active] })
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: [active] })
    const archive = vi.fn<VersionedTemplatesClient['archive']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: true, data: { templateId: ID.template, archivedAt: ID.archivedAt } })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, archive }))

    await user.click(await screen.findByRole('button', { name: 'Archivar checklist' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar archivado' }))
    expect(await screen.findByText(
      'No pudimos confirmar el archivado ni actualizar la lista. Actualiza la lista antes de reintentar; no se reintentará automáticamente.',
    )).toBeInTheDocument()
    expect(archive).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeDisabled()
    expect(screen.queryByText('Archivada')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Actualizar lista' }))
    await waitFor(() => expect(listLifecycle).toHaveBeenCalledTimes(3))
    expect(await screen.findByText(
      'No pudimos confirmar el archivado; la checklist sigue activa en la lista actualizada. Revisa el estado actual y, si corresponde, vuelve a intentarlo con una nueva confirmación.',
    )).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeEnabled()
    expect(archive).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Archivar checklist' }))
    const fresh = await screen.findByRole('alertdialog')
    expect(archive).toHaveBeenCalledTimes(1)
    await user.click(within(fresh).getByRole('button', { name: 'Confirmar archivado' }))
    expect(await screen.findByText(
      'Checklist «Montacargas diario» archivada. Todas sus versiones dejaron de ofrecerse para nuevas asignaciones; las asignaciones existentes y el historial se conservan.',
    )).toBeInTheDocument()
    expect(archive).toHaveBeenCalledTimes(2)
  })

  it('reports a referenced draft truthfully without refreshing or retrying', async () => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true, data: [metadata()],
    })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValue({ ok: false, reason: 'referenced' })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText(
      'No se eliminó el borrador v2 de «Montacargas diario»: tiene asignaciones o inspecciones asociadas y no se puede borrar.',
    )).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    expect(listLifecycle).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { level: 3, name: 'Montacargas diario' })).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it.each([
    ['unauthorized', 'No tienes permiso para administrar plantillas versionadas.'],
    ['invalid', 'El servidor rechazó la solicitud de eliminación del borrador. Actualiza la lista antes de continuar.'],
    ['unsupported', 'La eliminación de borradores no está disponible en este proyecto.'],
  ] as const)('maps delete %s failures truthfully without refresh or retry', async (reason, copy) => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true, data: [metadata()],
    })
    const deleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
      .mockResolvedValue({ ok: false, reason })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, deleteDraft }))

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(await screen.findByText(copy)).toBeInTheDocument()
    expect(deleteDraft).toHaveBeenCalledTimes(1)
    expect(listLifecycle).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { level: 3, name: 'Montacargas diario' })).toBeInTheDocument()
  })

  it.each([
    ['unauthorized', 'No tienes permiso para administrar plantillas versionadas.'],
    ['invalid', 'El servidor rechazó la solicitud de archivado. Actualiza la lista antes de continuar.'],
    ['unsupported', 'El archivado de checklists no está disponible en este proyecto.'],
  ] as const)('maps archive %s failures truthfully without refresh or retry', async (reason, copy) => {
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true, data: [metadata({ publishedAt: ID.publishedAt, draftRevision: null })],
    })
    const archive = vi.fn<VersionedTemplatesClient['archive']>()
      .mockResolvedValue({ ok: false, reason })
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, archive }))

    await user.click(await screen.findByRole('button', { name: 'Archivar checklist' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar archivado' }))
    expect(await screen.findByText(copy)).toBeInTheDocument()
    expect(archive).toHaveBeenCalledTimes(1)
    expect(listLifecycle).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeEnabled()
  })

  it('blocks overlapping open, refresh, lifecycle and other destructive actions while a lifecycle write is pending', async () => {
    const rows = [
      metadata({ id: ID.version, templateId: ID.template, version: 3, publishedAt: ID.publishedAt, draftRevision: null }),
      metadata({ id: ID.otherVersion, templateId: ID.otherTemplate, title: 'Borrador aparte', draftRevision: ID.revision }),
    ]
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true, data: rows,
    })
    let finish: (result: { ok: true; data: { templateId: string; archivedAt: string } }) => void = () => {}
    const archive = vi.fn<VersionedTemplatesClient['archive']>(() => new Promise((resolve) => { finish = resolve }))
    const read = vi.fn<VersionedTemplatesClient['read']>()
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, archive, read }))

    await user.click(await screen.findByRole('button', { name: 'Archivar checklist' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar archivado' }))
    expect(screen.getAllByRole('button', { name: 'Archivar checklist' }).every((button) => button.hasAttribute('disabled'))).toBe(true)
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Editar borrador' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Actualizar lista' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '+ Nueva plantilla' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    expect(read).not.toHaveBeenCalled()

    await act(async () => {
      finish({ ok: true, data: { templateId: ID.template, archivedAt: ID.archivedAt } })
    })
    expect(archive).toHaveBeenCalledTimes(1)
  })

  it('blocks lifecycle actions while the editor is open and during a pending publish', async () => {
    const rows = [
      metadata({ id: ID.version, templateId: ID.template, version: 2, draftRevision: ID.revision }),
      metadata({
        id: ID.otherVersion, templateId: ID.template, version: 1,
        publishedAt: ID.publishedAt, draftRevision: null,
      }),
    ]
    const listLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
      ok: true, data: rows,
    })
    const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({
      ok: true, data: draftVersion(),
    })
    let finishPublish: (result: {
      ok: true; data: VersionedTemplateVersion
    }) => void = () => {}
    const publish = vi.fn<VersionedTemplatesClient['publish']>(
      () => new Promise((resolve) => { finishPublish = resolve }),
    )
    const user = setupUser()
    renderPanel(fakeClient({ listLifecycle, read, publish }))

    await user.click(await screen.findByRole('button', { name: 'Editar borrador' }))
    await screen.findByRole('form', { name: 'Borrador de checklist versionada' })
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(screen.getByText('Cierra el editor para archivar checklists o eliminar borradores.')).toBeInTheDocument()

    const publishButton = screen.getByRole('button', { name: 'Publicar versión' })
    act(() => {
      publishButton.click()
      publishButton.click()
    })
    expect(publish).toHaveBeenCalledExactlyOnceWith(ID.template, ID.version, ID.revision)
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Eliminar borrador' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Actualizar lista' })).toBeDisabled()

    await act(async () => {
      finishPublish({ ok: true, data: publishedVersion() })
    })
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Archivar checklist' })).toBeEnabled()
  })

  it('ignores a late lifecycle response after the authenticated client is replaced', async () => {
    let finishDelete: (result: {
      ok: true; data: { templateId: string; versionId: string; templateRemoved: boolean }
    }) => void = () => {}
    const oldDelete = vi.fn<VersionedTemplatesClient['deleteDraft']>(
      () => new Promise((resolve) => { finishDelete = resolve }),
    )
    const oldClient = fakeClient({
      listLifecycle: vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
        ok: true, data: [metadata({ title: 'Cliente anterior' })],
      }),
      deleteDraft: oldDelete,
    })
    const newDelete = vi.fn<VersionedTemplatesClient['deleteDraft']>()
    const newClient = fakeClient({
      listLifecycle: vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
        ok: true, data: [metadata({ title: 'Cliente nuevo' })],
      }),
      deleteDraft: newDelete,
    })
    const user = setupUser()
    const view = renderPanel(oldClient)

    await user.click(await screen.findByRole('button', { name: 'Eliminar borrador' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmar eliminación' }))
    expect(oldDelete).toHaveBeenCalledTimes(1)
    view.rerender(panelTree(newClient))
    expect(await screen.findByRole('heading', { level: 3, name: 'Cliente nuevo' })).toBeInTheDocument()

    await act(async () => {
      finishDelete({ ok: true, data: { templateId: ID.template, versionId: ID.version, templateRemoved: true } })
    })
    expect(screen.queryByText(/Cliente anterior/)).not.toBeInTheDocument()
    expect(screen.queryByText(/eliminado definitivamente/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Cliente nuevo' })).toBeInTheDocument()
    expect(oldDelete).toHaveBeenCalledTimes(1)
    expect(newDelete).not.toHaveBeenCalled()
  })

  it('ignores a late list response after the authenticated client is replaced', async () => {
    let finishList: (result: {
      ok: true; data: readonly VersionedTemplateLifecycleMetadata[]
    }) => void = () => {}
    const oldList = vi.fn<VersionedTemplatesClient['listLifecycle']>(
      () => new Promise((resolve) => { finishList = resolve }),
    )
    const oldClient = fakeClient({ listLifecycle: oldList })
    const newClient = fakeClient({
      listLifecycle: vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({
        ok: true, data: [metadata({ title: 'Cliente nuevo' })],
      }),
    })
    const view = renderPanel(oldClient)
    await waitFor(() => expect(oldList).toHaveBeenCalledTimes(1))

    view.rerender(panelTree(newClient))
    expect(await screen.findByRole('heading', { level: 3, name: 'Cliente nuevo' })).toBeInTheDocument()
    await act(async () => {
      finishList({ ok: true, data: [metadata({ title: 'Cliente anterior' })] })
    })
    expect(screen.queryByText(/Cliente anterior/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Cliente nuevo' })).toBeInTheDocument()
  })
})
