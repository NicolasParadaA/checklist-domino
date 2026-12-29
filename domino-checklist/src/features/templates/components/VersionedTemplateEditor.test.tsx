import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type {
  SaveVersionedTemplateDraftInput,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
  VersionedTemplatesResult,
} from '../api/versionedTemplatesClient'
import type { VersionedAnswerDefinition } from '../model/versionedAnswerModel'
import { VersionedTemplateEditor, type VersionedTemplateEditorProps } from './VersionedTemplateEditor'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const ID = {
  d1: '10000000-0000-4000-8000-000000000001',
  d2: '10000000-0000-4000-8000-000000000002',
  d3: '10000000-0000-4000-8000-000000000003',
  q1: '20000000-0000-4000-8000-000000000001',
  q2: '20000000-0000-4000-8000-000000000002',
  o1: '30000000-0000-4000-8000-000000000001',
  o2: '30000000-0000-4000-8000-000000000002',
  version: '50000000-0000-4000-8000-000000000001',
  otherVersion: '50000000-0000-4000-8000-000000000002',
  template: '60000000-0000-4000-8000-000000000001',
  revision: '70000000-0000-4000-8000-000000000001',
  otherRevision: '70000000-0000-4000-8000-000000000002',
  savedVersion: '80000000-0000-4000-8000-000000000001',
  nextRevision: '90000000-0000-4000-8000-000000000001',
  latestRevision: '90000000-0000-4000-8000-000000000002',
  finalRevision: '90000000-0000-4000-8000-000000000003',
}

function baseDefinition(): VersionedAnswerDefinition {
  return {
    default_options: [
      { id: ID.d1, label: 'Conforme', outcome: 'favorable', credit: 'full' },
      { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
      { id: ID.d3, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
    ],
    questions: [
      { id: ID.q1, prompt: 'Extintor vigente', weight: 10 },
      {
        id: ID.q2,
        prompt: 'Señalización',
        weight: 5,
        options: [
          { id: ID.o1, label: 'Aplica', outcome: 'informative', credit: 'excluded' },
          { id: ID.o2, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
        ],
      },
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
    items: ['Extintor vigente', 'Señalización'],
    publishedAt: null,
    draftRevision: ID.revision,
    definition: baseDefinition(),
    ...overrides,
  }
}

function publishedVersion(overrides: Partial<VersionedTemplateVersion> = {}): VersionedTemplateVersion {
  return draftVersion({
    title: 'Montacargas publicado',
    publishedAt: '2026-12-09T10:00:00Z',
    draftRevision: null,
    ...overrides,
  })
}

function savedFrom(
  input: SaveVersionedTemplateDraftInput,
  overrides: Partial<VersionedTemplateVersion> = {},
): VersionedTemplateVersion {
  return {
    id: input.templateId === null ? ID.savedVersion : input.expectedVersionId,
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
    read: vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: null }),
    list: vi.fn<VersionedTemplatesClient['list']>().mockResolvedValue({ ok: true, data: [] }),
    listLifecycle: vi.fn<VersionedTemplatesClient['listLifecycle']>().mockResolvedValue({ ok: true, data: [] }),
    saveDraft: vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    })),
    publish: vi.fn<VersionedTemplatesClient['publish']>().mockResolvedValue({ ok: false, reason: 'unsupported' }),
    archive: vi.fn<VersionedTemplatesClient['archive']>().mockResolvedValue({ ok: false, reason: 'unsupported' }),
    deleteDraft: vi.fn<VersionedTemplatesClient['deleteDraft']>().mockResolvedValue({ ok: false, reason: 'unsupported' }),
    ...overrides,
  }
}

function optionSet(legend: string) {
  return screen.getByRole('group', { name: legend })
}

function optionField(set: HTMLElement, index: number) {
  return within(set).getByRole('group', { name: `Respuesta ${index}` })
}

function setupUser() {
  // Keep real pointer/focus behavior without setTimeout delays between events.
  return userEvent.setup({ delay: null })
}

describe('VersionedTemplateEditor', () => {
  it('rejects variant-incompatible render props at compile time', () => {
    const client = fakeClient()
    // @ts-expect-error creationAction is only valid with variant="creation".
    const defaultWithCreationAction: VersionedTemplateEditorProps = {
      client,
      initial: { kind: 'new' },
      creationAction: () => null,
    }
    // @ts-expect-error creationSidebar is only valid with variant="creation".
    const defaultWithCreationSidebar: VersionedTemplateEditorProps = {
      client,
      initial: { kind: 'new' },
      creationSidebar: () => null,
    }
    // @ts-expect-error publishControl is not valid on the creation variant.
    const creationWithPublishControl: VersionedTemplateEditorProps = { publishControl: () => null,
      client,
      initial: { kind: 'new' },
      variant: 'creation',
      creationAction: () => null,
      creationSidebar: () => null,
    }
    // @ts-expect-error creation props require the creation variant.
    const creationWithoutVariant: VersionedTemplateEditorProps = {
      client,
      initial: { kind: 'new' },
      creationAction: () => null,
      creationSidebar: () => null,
    }
    expect([
      defaultWithCreationAction,
      defaultWithCreationSidebar,
      creationWithPublishControl,
      creationWithoutVariant,
    ]).toHaveLength(4)
  })

  it('creates a new draft with exact default options, audit settings and creation key', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

    expect(screen.getByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
    expect(screen.getByText('La publicación de esta versión todavía no está disponible.')).toBeInTheDocument()

    const title = screen.getByLabelText('Título')
    const area = screen.getByLabelText('Área')
    // These workflows check persisted values, not per-key timing in text fields.
    fireEvent.change(title, { target: { value: 'Montacargas diario' } })
    await user.selectOptions(area, 'premises')

    const defaults = optionSet('Respuestas predeterminadas')
    const defaultOne = optionField(defaults, 1)
    fireEvent.change(within(defaultOne).getByLabelText('Etiqueta de la respuesta 1'), {
      target: { value: 'Óptimo' },
    })
    const outcomeOne = within(defaultOne).getByLabelText('Tipo de respuesta 1')
    expect(within(outcomeOne).getAllByRole('option').map((entry) => entry.textContent))
      .toEqual(['Favorable', 'Desfavorable', 'No aplica', 'Informativa'])
    expect(outcomeOne).toHaveValue('favorable')
    await user.selectOptions(outcomeOne, 'informative')
    const fullCredit = within(defaultOne).getByLabelText('Otorga puntaje completo a la respuesta 1')
    expect(fullCredit).not.toBeChecked()
    await user.click(fullCredit)
    expect(fullCredit).toBeChecked()

    await user.click(within(defaults).getByRole('button', { name: 'Agregar respuesta' }))
    const defaultFour = optionField(defaults, 4)
    fireEvent.change(within(defaultFour).getByLabelText('Etiqueta de la respuesta 4'), {
      target: { value: 'Aplica' },
    })
    expect(within(defaultFour).getByLabelText('Tipo de respuesta 4')).toHaveValue('informative')
    expect(within(defaultFour).getByLabelText('Otorga puntaje completo a la respuesta 4')).not.toBeChecked()

    const questionOne = screen.getByRole('group', { name: 'Pregunta 1' })
    fireEvent.change(within(questionOne).getByLabelText('Texto de la pregunta 1'), {
      target: { value: 'Extintor vigente' },
    })
    expect(within(questionOne).getByLabelText('Puntaje de la pregunta 1')).toBeDisabled()
    const auditToggle = screen.getByLabelText('Activar auditoría')
    expect(screen.getByLabelText('Umbral de aprobación (%)')).toBeDisabled()
    await user.click(auditToggle)
    expect(screen.getByLabelText('Umbral de aprobación (%)')).toBeEnabled()
    fireEvent.change(screen.getByLabelText('Umbral de aprobación (%)'), { target: { value: '80' } })
    const weightOne = within(questionOne).getByLabelText('Puntaje de la pregunta 1')
    expect(weightOne).toBeEnabled()
    fireEvent.change(weightOne, { target: { value: '10' } })

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')
    expect(firstInput.creationKey).toMatch(UUID_PATTERN)
    expect(firstInput.title).toBe('Montacargas diario')
    expect(firstInput.area).toBe('premises')
    const definition = firstInput.definition
    expect(definition.default_options).toHaveLength(4)
    expect(definition.default_options.slice(0, 3)).toMatchObject([
      { label: 'Óptimo', outcome: 'informative', credit: 'full' },
      { label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
      { label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
    ])
    for (const option of definition.default_options) expect(option.id).toMatch(UUID_PATTERN)
    expect(new Set(definition.default_options.map((option) => option.id)).size).toBe(4)
    expect(definition.default_options[3]).toMatchObject({ label: 'Aplica', outcome: 'informative', credit: 'excluded' })
    expect(definition.questions).toHaveLength(1)
    expect(definition.questions[0]).toMatchObject({ prompt: 'Extintor vigente', weight: 10 })
    expect(definition.questions[0].id).toMatch(UUID_PATTERN)
    expect('options' in definition.questions[0]).toBe(false)
    expect(definition.audit).toEqual({ enabled: true, passing_percent: 80 })
  })

  it('clones per-question options, keeps default labels separate and reorders questions on create', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas diario' } })
    const defaults = optionSet('Respuestas predeterminadas')
    const defaultOne = optionField(defaults, 1)
    fireEvent.change(within(defaultOne).getByLabelText('Etiqueta de la respuesta 1'), {
      target: { value: 'Óptimo' },
    })
    await user.selectOptions(within(defaultOne).getByLabelText('Tipo de respuesta 1'), 'informative')
    await user.click(within(defaultOne).getByLabelText('Otorga puntaje completo a la respuesta 1'))
    await user.click(within(defaults).getByRole('button', { name: 'Agregar respuesta' }))
    const defaultFour = optionField(defaults, 4)
    fireEvent.change(within(defaultFour).getByLabelText('Etiqueta de la respuesta 4'), {
      target: { value: 'Aplica' },
    })

    const questionOne = screen.getByRole('group', { name: 'Pregunta 1' })
    fireEvent.change(within(questionOne).getByLabelText('Texto de la pregunta 1'), {
      target: { value: 'Extintor vigente' },
    })
    await user.click(screen.getByLabelText('Activar auditoría'))
    fireEvent.change(screen.getByLabelText('Umbral de aprobación (%)'), { target: { value: '80' } })
    const weightOne = within(questionOne).getByLabelText('Puntaje de la pregunta 1')
    fireEvent.change(weightOne, { target: { value: '10' } })

    await user.click(screen.getByRole('button', { name: 'Agregar pregunta' }))
    const questionTwo = screen.getByRole('group', { name: 'Pregunta 2' })
    fireEvent.change(within(questionTwo).getByLabelText('Texto de la pregunta 2'), {
      target: { value: 'Señalización' },
    })
    const weightTwo = within(questionTwo).getByLabelText('Puntaje de la pregunta 2')
    fireEvent.change(weightTwo, { target: { value: '5' } })
    await user.selectOptions(within(questionTwo).getByLabelText('Respuestas de la pregunta 2'), 'custom')
    const customTwo = within(questionTwo).getByRole('group', { name: 'Respuestas propias de la pregunta 2' })
    const customOne = optionField(customTwo, 1)
    const overrideLabel = within(customOne).getByLabelText('Etiqueta de la respuesta 1')
    fireEvent.change(overrideLabel, { target: { value: 'Señalización visible' } })
    expect(within(defaultOne).getByLabelText('Etiqueta de la respuesta 1')).toHaveValue('Óptimo')

    await user.click(screen.getByRole('button', { name: 'Subir pregunta 2' }))
    expect(within(screen.getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'))
      .toHaveValue('Señalización')
    expect(within(screen.getByRole('group', { name: 'Pregunta 2' })).getByLabelText('Texto de la pregunta 2'))
      .toHaveValue('Extintor vigente')

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')
    const definition = firstInput.definition
    expect(definition.questions).toHaveLength(2)
    expect(definition.questions[0]).toMatchObject({ prompt: 'Señalización', weight: 5 })
    expect(definition.questions[0].id).toMatch(UUID_PATTERN)
    expect(definition.questions[0].options).toHaveLength(4)
    expect(definition.questions[0].options?.[0]).toEqual({
      ...definition.default_options[0], label: 'Señalización visible',
    })
    expect(definition.questions[1]).toMatchObject({ prompt: 'Extintor vigente', weight: 10 })
    expect(definition.questions[1].id).toMatch(UUID_PATTERN)
    expect('options' in definition.questions[1]).toBe(false)
    expect(definition.audit).toEqual({ enabled: true, passing_percent: 80 })
  })

  it('uses the returned create revision on the next save', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input),
    }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

    const title = screen.getByLabelText('Título')
    fireEvent.change(title, { target: { value: 'Montacargas' } })
    fireEvent.change(screen.getByLabelText('Texto de la pregunta 1'), { target: { value: 'Extintor' } })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')

    fireEvent.change(title, { target: { value: 'Montacargas revisado' } })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
    expect(saveDraft.mock.calls[1][0]).toEqual({
      templateId: ID.template,
      expectedVersionId: ID.savedVersion,
      expectedDraftRevision: ID.nextRevision,
      title: 'Montacargas revisado',
      area: 'vehicles',
      definition: firstInput.definition,
    })
  })

  it('keeps inherited and cloned override sets on an existing draft and saves the exact revision input', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input, { version: 2 }),
    }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'draft', version: draftVersion() }} />)

    const defaults = optionSet('Respuestas predeterminadas')
    const defaultOne = optionField(defaults, 1)
    const defaultLabel = within(defaultOne).getByLabelText('Etiqueta de la respuesta 1')
    fireEvent.change(defaultLabel, { target: { value: 'Conforme total' } })
    expect(within(defaultOne).getByLabelText('Tipo de respuesta 1')).toHaveValue('favorable')

    const questionOne = screen.getByRole('group', { name: 'Pregunta 1' })
    const modeOne = within(questionOne).getByLabelText('Respuestas de la pregunta 1')
    expect(modeOne).toHaveValue('inherit')
    expect(within(questionOne).queryByRole('group', { name: 'Respuestas propias de la pregunta 1' }))
      .not.toBeInTheDocument()
    await user.selectOptions(modeOne, 'custom')
    const clonedOne = within(questionOne).getByRole('group', { name: 'Respuestas propias de la pregunta 1' })
    expect(within(optionField(clonedOne, 1)).getByLabelText('Etiqueta de la respuesta 1'))
      .toHaveValue('Conforme total')
    await user.selectOptions(modeOne, 'inherit')
    expect(within(questionOne).queryByRole('group', { name: 'Respuestas propias de la pregunta 1' }))
      .not.toBeInTheDocument()

    const questionTwo = screen.getByRole('group', { name: 'Pregunta 2' })
    expect(within(questionTwo).getByLabelText('Respuestas de la pregunta 2')).toHaveValue('custom')
    const overrideSet = within(questionTwo).getByRole('group', { name: 'Respuestas propias de la pregunta 2' })
    const overrideOne = optionField(overrideSet, 1)
    const overrideLabel = within(overrideOne).getByLabelText('Etiqueta de la respuesta 1')
    fireEvent.change(overrideLabel, { target: { value: 'Aplica con evidencia' } })
    const overrideCredit = within(overrideOne).getByLabelText('Otorga puntaje completo a la respuesta 1')
    expect(overrideCredit).not.toBeChecked()
    await user.click(overrideCredit)
    expect(within(defaultOne).getByLabelText('Etiqueta de la respuesta 1')).toHaveValue('Conforme total')

    const weightOne = within(questionOne).getByLabelText('Puntaje de la pregunta 1')
    fireEvent.change(weightOne, { target: { value: '12' } })
    const weightTwo = within(questionTwo).getByLabelText('Puntaje de la pregunta 2')
    fireEvent.change(weightTwo, { target: { value: '7' } })
    const threshold = screen.getByLabelText('Umbral de aprobación (%)')
    fireEvent.change(threshold, { target: { value: '75.5' } })

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    expect(firstInput).toEqual({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.revision,
      title: 'Montacargas diario',
      area: 'vehicles',
      definition: {
        default_options: [
          { id: ID.d1, label: 'Conforme total', outcome: 'favorable', credit: 'full' },
          { id: ID.d2, label: 'No conforme', outcome: 'unfavorable', credit: 'zero' },
          { id: ID.d3, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
        ],
        questions: [
          { id: ID.q1, prompt: 'Extintor vigente', weight: 12 },
          {
            id: ID.q2,
            prompt: 'Señalización',
            weight: 7,
            options: [
              { id: ID.o1, label: 'Aplica con evidencia', outcome: 'informative', credit: 'full' },
              { id: ID.o2, label: 'No aplica', outcome: 'not_applicable', credit: 'excluded' },
            ],
          },
        ],
        audit: { enabled: true, passing_percent: 75.5 },
      },
    })
    if (firstInput.templateId === null) throw new Error('Expected an update input.')
    expect('options' in firstInput.definition.questions[0]).toBe(false)
  })

  it('disables audit and chains the returned revision without losing weights', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockImplementation(async (input) => ({
      ok: true as const, data: savedFrom(input, { version: 2 }),
    }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'draft', version: draftVersion() }} />)

    const questionOne = screen.getByRole('group', { name: 'Pregunta 1' })
    const questionTwo = screen.getByRole('group', { name: 'Pregunta 2' })
    const weightOne = within(questionOne).getByLabelText('Puntaje de la pregunta 1')
    fireEvent.change(weightOne, { target: { value: '12' } })
    const weightTwo = within(questionTwo).getByLabelText('Puntaje de la pregunta 2')
    fireEvent.change(weightTwo, { target: { value: '7' } })

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)

    await user.click(screen.getByLabelText('Activar auditoría'))
    expect(screen.getByLabelText('Umbral de aprobación (%)')).toBeDisabled()
    expect(weightOne).toHaveValue(12)
    expect(weightTwo).toHaveValue(7)
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
    expect(saveDraft.mock.calls[1][0]).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: ID.nextRevision,
      definition: {
        questions: [
          { id: ID.q1, weight: 12 },
          { id: ID.q2, weight: 7 },
        ],
        audit: { enabled: false, passing_percent: null },
      },
    })
    expect(saveDraft.mock.calls[1][0].definition.questions[0]).not.toHaveProperty('options')
  })

  it('clones a published version with a null revision token and offers reload-to-list on conflict', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockResolvedValue({ ok: false, reason: 'stale' })
    const client = fakeClient({ saveDraft })
    const onReloadToList = vi.fn()
    const user = setupUser()
    render(
      <VersionedTemplateEditor
        client={client}
        initial={{ kind: 'clone', version: publishedVersion() }}
        onReloadToList={onReloadToList}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    const cloneAlert = await screen.findByRole('alert')
    expect(cloneAlert).toHaveTextContent(/no se guardó o no pudimos confirmar/i)
    expect(cloneAlert).toHaveTextContent(/recarga la lista/i)
    expect(cloneAlert).not.toHaveTextContent(/lee la versión guardada/i)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(saveDraft.mock.calls[0][0]).toEqual({
      templateId: ID.template,
      expectedVersionId: ID.version,
      expectedDraftRevision: null,
      title: 'Montacargas publicado',
      area: 'vehicles',
      definition: baseDefinition(),
    })
    expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Título')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Reintentar guardado' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Leer versión guardada' })).not.toBeInTheDocument()
    expect(screen.queryByText('Borrador guardado: v2.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recargar lista' }))
    expect(onReloadToList).toHaveBeenCalledTimes(1)
    expect(saveDraft).toHaveBeenCalledTimes(1)
  })

  it('blocks a published clone without promising a recovery action that is unavailable', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockResolvedValue({ ok: false, reason: 'stale' })
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'clone', version: publishedVersion() }} />)

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/no se guardó o no pudimos confirmar/i)
    expect(alert).not.toHaveTextContent(/lee la versión guardada/i)
    expect(alert).not.toHaveTextContent(/recarga la lista/i)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Título')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Leer versión guardada' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recargar lista' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar guardado' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()
    await Promise.resolve()
    expect(saveDraft).toHaveBeenCalledTimes(1)
  })

  it('freezes an uncertain create, blocks editing, and manually retries the exact same request', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockImplementationOnce(async (input) => ({ ok: true as const, data: savedFrom(input) }))
      .mockImplementation(async (input) => ({
        ok: true as const, data: savedFrom(input, { draftRevision: ID.finalRevision }),
      }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas' } })
    fireEvent.change(within(screen.getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'), {
      target: { value: 'Extintor' },
    })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/creación del borrador/i)
    expect(screen.getByRole('alert')).not.toHaveTextContent(/recarga la lista/i)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')
    expect(firstInput.creationKey).toMatch(UUID_PATTERN)
    expect(screen.getByLabelText('Título')).toBeDisabled()
    expect(within(screen.getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'))
      .toBeDisabled()
    expect(within(optionSet('Respuestas predeterminadas')).getByLabelText('Etiqueta de la respuesta 1'))
      .toBeDisabled()
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reintentar guardado' })).toBeEnabled()
    expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()
    await Promise.resolve()
    expect(saveDraft).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Reintentar guardado' }))
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(2)
    expect(saveDraft.mock.calls[1][0]).toBe(firstInput)
    expect(saveDraft.mock.calls[1][0]).toEqual(firstInput)
    expect(screen.getByLabelText('Título')).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Reintentar guardado' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas revisado' } })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(3))
    expect(saveDraft.mock.calls[2][0]).toEqual({
      templateId: ID.template,
      expectedVersionId: ID.savedVersion,
      expectedDraftRevision: ID.nextRevision,
      title: 'Montacargas revisado',
      area: 'vehicles',
      definition: firstInput.definition,
    })
  })

  it('reopens an uncertain create after a definitive invalid retry and reuses its unused creation key', async () => {
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
      .mockResolvedValueOnce({ ok: false, reason: 'invalid' })
      .mockImplementationOnce(async (input) => ({ ok: true as const, data: savedFrom(input) }))
      .mockImplementation(async (input) => ({
        ok: true as const, data: savedFrom(input, { draftRevision: ID.finalRevision }),
      }))
    const client = fakeClient({ saveDraft })
    const user = setupUser()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas' } })
    fireEvent.change(screen.getByLabelText('Texto de la pregunta 1'), { target: { value: 'Extintor' } })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/creación del borrador/i)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const firstInput = saveDraft.mock.calls[0][0]
    if (firstInput.templateId !== null) throw new Error('Expected a create input.')

    await user.click(screen.getByRole('button', { name: 'Reintentar guardado' }))
    expect(await screen.findByText(/El servidor rechazó los datos del borrador/)).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(2)
    expect(saveDraft.mock.calls[1][0]).toBe(firstInput)
    await Promise.resolve()
    expect(saveDraft).toHaveBeenCalledTimes(2)

    const title = screen.getByLabelText('Título')
    const prompt = screen.getByLabelText('Texto de la pregunta 1')
    expect(title).toBeEnabled()
    expect(title).toHaveValue('Montacargas')
    expect(prompt).toBeEnabled()
    expect(prompt).toHaveValue('Extintor')
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Reintentar guardado' })).not.toBeInTheDocument()

    fireEvent.change(title, { target: { value: 'Montacargas corregido' } })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(3))
    const correctedInput = saveDraft.mock.calls[2][0]
    if (correctedInput.templateId !== null) throw new Error('Expected a create input.')
    expect(correctedInput.creationKey).toBe(firstInput.creationKey)
    expect(correctedInput.title).toBe('Montacargas corregido')
    expect(correctedInput.definition).toEqual(firstInput.definition)
    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas corregido 2' } })
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(4))
    expect(saveDraft.mock.calls[3][0]).toEqual({
      templateId: ID.template,
      expectedVersionId: ID.savedVersion,
      expectedDraftRevision: ID.nextRevision,
      title: 'Montacargas corregido 2',
      area: 'vehicles',
      definition: firstInput.definition,
    })
  })

  it.each(['unconfirmed', 'stale', 'unauthorized', 'unsupported', 'transport'] as const)(
    'keeps the frozen create request when a manual retry fails with %s',
    async (reason) => {
      const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
        .mockResolvedValueOnce({ ok: false, reason: 'unconfirmed' })
        .mockImplementationOnce(() => {
          if (reason === 'transport') return Promise.reject(new Error('network'))
          return Promise.resolve({ ok: false as const, reason })
        })
        .mockImplementationOnce(async (input) => ({ ok: true as const, data: savedFrom(input) }))
      const client = fakeClient({ saveDraft })
      const user = setupUser()
      render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

      fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Montacargas' } })
      fireEvent.change(screen.getByLabelText('Texto de la pregunta 1'), { target: { value: 'Extintor' } })
      await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/creación del borrador/i)
      expect(saveDraft).toHaveBeenCalledTimes(1)
      const firstInput = saveDraft.mock.calls[0][0]
      if (firstInput.templateId !== null) throw new Error('Expected a create input.')

      await user.click(screen.getByRole('button', { name: 'Reintentar guardado' }))
      if (reason === 'unauthorized') {
        expect(await screen.findByText(/No tienes permiso para administrar plantillas versionadas/))
          .toBeInTheDocument()
      } else if (reason === 'unsupported') {
        expect(await screen.findByText(/Guardar borradores versionados no está disponible/))
          .toBeInTheDocument()
      } else {
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
      }
      expect(saveDraft).toHaveBeenCalledTimes(2)
      expect(saveDraft.mock.calls[1][0]).toBe(firstInput)
      expect(screen.getByLabelText('Título')).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Reintentar guardado' })).toBeEnabled()
      expect(screen.queryByText(/El servidor rechazó los datos del borrador/)).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Reintentar guardado' }))
      expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
      expect(saveDraft).toHaveBeenCalledTimes(3)
      expect(saveDraft.mock.calls[2][0]).toBe(firstInput)
      expect(screen.getByLabelText('Título')).toBeEnabled()
    },
  )

  it('keeps one synchronous in-flight lock across rapid submits', async () => {
    let finish: (result: VersionedTemplatesResult<VersionedTemplateVersion>) => void = () => {}
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>(
      () => new Promise((resolve) => { finish = resolve }),
    )
    const client = fakeClient({ saveDraft })
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'draft', version: draftVersion() }} />)

    const form = screen.getByRole('form', { name: 'Borrador de checklist versionada' })
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Guardando…' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Guardando borrador…')
    expect(screen.getByLabelText('Título')).toBeDisabled()

    const input = saveDraft.mock.calls[0][0]
    await act(async () => {
      finish({ ok: true, data: savedFrom(input, { version: 2 }) })
    })
    expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    expect(saveDraft).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Título')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled()
  })

  it.each(['failed', 'missing'] as const)(
    'does not offer a list reload after a %s authoritative read without a reload action',
    async (state) => {
      const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue(
        state === 'failed' ? { ok: false, reason: 'unconfirmed' } : { ok: true, data: null },
      )
      const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>().mockResolvedValue({ ok: false, reason: 'stale' })
      render(<VersionedTemplateEditor client={fakeClient({ read, saveDraft })} initial={{ kind: 'draft', version: draftVersion() }} />)

      fireEvent.submit(screen.getByRole('form', { name: 'Borrador de checklist versionada' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Leer versión guardada' }))
      const failure = state === 'failed' ? /No pudimos leer la versión guardada/ : /La versión guardada ya no está disponible/
      await screen.findByText(failure)
      const alert = screen.getByRole('alert')
      expect(alert).not.toHaveTextContent(/recarga la lista/i)
      expect(within(alert).queryByRole('button', { name: 'Recargar lista' })).not.toBeInTheDocument()
      expect(within(alert).getByRole('button', { name: 'Leer versión guardada' })).toBeEnabled()
      expect(saveDraft).toHaveBeenCalledTimes(1)
      expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
    },
  )

  it.each(['stale', 'unconfirmed'] as const)(
    'does not re-POST a %s existing write and recovers through an authoritative read revision',
    async (reason) => {
      const latest = draftVersion({
        title: 'Montacargas del servidor',
        draftRevision: ID.latestRevision,
        definition: baseDefinition(),
      })
      const read = vi.fn<VersionedTemplatesClient['read']>().mockResolvedValue({ ok: true, data: latest })
      const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
        .mockResolvedValueOnce({ ok: false, reason })
        .mockImplementation(async (input) => ({ ok: true as const, data: savedFrom(input, { version: 2 }) }))
      const client = fakeClient({ read, saveDraft })
      const user = setupUser()
      render(<VersionedTemplateEditor client={client} initial={{ kind: 'draft', version: draftVersion() }} />)

      const title = screen.getByLabelText('Título')
      fireEvent.change(title, { target: { value: 'Cambio local' } })
      await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/no se guardó o no pudimos confirmar/i)
      expect(screen.getByRole('alert')).toHaveTextContent(/lee la versión guardada/i)
      expect(screen.getByRole('alert')).not.toHaveTextContent(/recarga la lista/i)
      expect(saveDraft).toHaveBeenCalledTimes(1)
      expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()
      expect(title).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
      expect(read).not.toHaveBeenCalled()
      await Promise.resolve()
      expect(saveDraft).toHaveBeenCalledTimes(1)

      await user.click(screen.getByRole('button', { name: 'Leer versión guardada' }))
      expect(await screen.findByText(/Versión actualizada desde el servidor: v2/)).toBeInTheDocument()
      expect(read).toHaveBeenCalledExactlyOnceWith(ID.version)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Título')).toHaveValue('Montacargas del servidor')
      expect(screen.getByLabelText('Título')).toBeEnabled()
      expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()

      const updatedTitle = screen.getByLabelText('Título')
      fireEvent.change(updatedTitle, { target: { value: 'Montacargas tras leer' } })
      await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
      await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
      expect(saveDraft.mock.calls[1][0]).toEqual({
        templateId: ID.template,
        expectedVersionId: ID.version,
        expectedDraftRevision: ID.latestRevision,
        title: 'Montacargas tras leer',
        area: 'vehicles',
        definition: latest.definition,
      })
      expect(await screen.findByText('Borrador guardado: v2.')).toBeInTheDocument()
    },
  )

  it('flushes pending responses when the injected source or key changes', async () => {
    let finish: (result: VersionedTemplatesResult<VersionedTemplateVersion>) => void = () => {}
    const saveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
      .mockImplementation(async (input) => ({ ok: true as const, data: savedFrom(input) }))
    const client = fakeClient({ saveDraft })
    const other = draftVersion({
      id: ID.otherVersion,
      version: 3,
      title: 'Checklist otra fuente',
      draftRevision: ID.otherRevision,
      definition: baseDefinition(),
    })
    const user = setupUser()
    const view = render(
      <VersionedTemplateEditor client={client} initial={{ kind: 'draft', version: draftVersion() }} sourceKey="usuario-a" />,
    )

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    expect(saveDraft).toHaveBeenCalledTimes(1)
    const oldInput = saveDraft.mock.calls[0][0]
    view.rerender(
      <VersionedTemplateEditor client={client} initial={{ kind: 'draft', version: other }} sourceKey="usuario-b" />,
    )
    expect(screen.getByLabelText('Título')).toHaveValue('Checklist otra fuente')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeEnabled()

    await act(async () => {
      finish({
        ok: true,
        data: savedFrom(oldInput, { id: ID.version, version: 9, title: 'Respuesta atrasada' }),
      })
    })
    expect(screen.getByLabelText('Título')).toHaveValue('Checklist otra fuente')
    expect(screen.queryByText(/Borrador guardado/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2))
    expect(saveDraft.mock.calls[1][0]).toMatchObject({
      templateId: ID.template,
      expectedVersionId: ID.otherVersion,
      expectedDraftRevision: ID.otherRevision,
      title: 'Checklist otra fuente',
    })
  })

  it('renders labeled groups, responsive fields and truthful status without a publish action', () => {
    const client = fakeClient()
    render(<VersionedTemplateEditor client={client} initial={{ kind: 'new' }} />)

    expect(screen.getByRole('form', { name: 'Borrador de checklist versionada' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Respuestas predeterminadas' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Pregunta 1' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Auditoría' })).toBeInTheDocument()
    expect(screen.getByLabelText('Título')).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(screen.getByLabelText('Área')).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(screen.getByLabelText('Umbral de aprobación (%)')).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(screen.getByLabelText('Texto de la pregunta 1')).toHaveClass('min-h-11', 'w-full', 'min-w-0')
    expect(screen.getByRole('button', { name: 'Guardar borrador' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /publicar/i })).not.toBeInTheDocument()
    expect(screen.getByText('La publicación de esta versión todavía no está disponible.')).toBeInTheDocument()
  })
})
