import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type {
  SaveVersionedTemplateDraftInput,
  VersionedTemplateMetadata,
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

function metadata(overrides: Partial<VersionedTemplateMetadata> = {}): VersionedTemplateMetadata {
  return {
    id: ID.version,
    templateId: ID.template,
    version: 2,
    title: 'Montacargas diario',
    area: 'vehicles',
    publishedAt: null,
    answerSchema: 2,
    draftRevision: ID.revision,
    ...overrides,
  }
}

function v1Metadata(overrides: Partial<VersionedTemplateMetadata> = {}): VersionedTemplateMetadata {
  return {
    id: ID.otherVersion,
    templateId: ID.otherTemplate,
    version: 1,
    title: 'Checklist legado',
    area: 'premises',
    publishedAt: null,
    answerSchema: 1,
    draftRevision: null,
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
  return {
    list: vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] }),
    read: vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: null }),
    saveDraft: vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    })),
    publish: vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({ ok: false, reason: 'stale' }),
    ...overrides,
  }
}

function setupUser() {
  return userEvent.setup({ delay: null })
}

async function openDraft(client: VersionedTemplatesClient) {
  render(<VersionedTemplatesPanel client={client} />)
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
    render(<VersionedTemplatesPanel client={fakeClient({ list, read, saveDraft, publish })} />)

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
    render(<VersionedTemplatesPanel client={fakeClient({ list, read, saveDraft, publish })} />)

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
    render(<VersionedTemplatesPanel client={fakeClient({ list, read, saveDraft, publish })} />)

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
    render(<VersionedTemplatesPanel client={fakeClient({ list, saveDraft, publish })} />)

    expect(await screen.findByRole('alert')).toHaveTextContent(copy)
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    expect(screen.queryByText('No hay versiones de checklist registradas.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nuevo borrador v2' })).toBeDisabled()
    expect(list).toHaveBeenCalledTimes(1)
    expect(saveDraft).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
  })
})

describe('VersionedTemplatesPanel editor and publish flow', () => {
  it('creates and saves a draft separately from publishing and uses the latest saved revision', async () => {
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
    render(<VersionedTemplatesPanel client={fakeClient({ list, saveDraft, publish })} />)

    expect(await screen.findByText('No hay versiones de checklist registradas.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Nuevo borrador v2' }))
    expect(screen.getByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(screen.getByText('Guarda el borrador antes de publicar.')).toBeInTheDocument()
    expect(screen.getByText(/Guardar y publicar son acciones separadas/)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas diario' } })
    fireEvent.change(screen.getByLabelText('Texto de la pregunta 1'), { target: { value: 'Extintor vigente' } })
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(screen.getByText('Guarda el borrador antes de publicar.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(publish).not.toHaveBeenCalled()
    expect(await screen.findByText('Montacargas diario')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled()
    expect(publish).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas corregido' } })
    expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeDisabled()
    expect(screen.getByText('Guarda los cambios del borrador antes de publicar.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(publish).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
    expect(saveDraft.mock.calls[1][0]).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.nextRevision,
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publicar versión' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v1 publicada.')).toBeInTheDocument()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledWith(ID.template, ID.version, ID.latestRevision)
    expect(saveDraft).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('form', { name: 'Borrador de checklist versionada' })).not.toBeInTheDocument()
    const item = screen.getByRole('listitem')
    expect(item).toHaveTextContent('Montacargas corregido')
    expect(item).toHaveTextContent('Publicada')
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
    render(<VersionedTemplatesPanel client={fakeClient({ list, read, saveDraft, publish })} />)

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
