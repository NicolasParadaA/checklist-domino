import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type {
  InspectionsClient,
  InspectionsResult,
  OpenedInspection,
  VersionedInspectionsClient,
  VersionedInspectionsFailureReason,
  VersionedOpenedInspection,
  VersionedOpenedInspectionV1,
  VersionedOpenedInspectionV2,
  VersionedPendingAssignment,
  VersionedStoredAnswer,
} from '../../inspections'
import { VersionedAssignmentInbox } from './VersionedAssignmentInbox'

const today = new Date(2026, 2, 29, 0, 30)
const scopeKey = 'worker-1:session-1:inbox'

const v1Id = '11111111-1111-4111-8111-111111111111'
const v2Id = '22222222-2222-4222-8222-222222222222'
const otherId = '33333333-3333-4333-8333-333333333333'
const v1TemplateId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const v2TemplateId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const v1AttemptId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const v2AttemptId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const otherAttemptId = 'abababab-abab-4bab-8bab-abababababab'
const otherTemplateId = 'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd'
const questionId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const optionId = 'f1111111-1111-4111-8111-111111111111'
const secondOptionId = 'f2222222-2222-4222-8222-222222222222'
const submittedAt = new Date(2026, 11, 12, 10, 11).toISOString()
const TIME = '12/12/2026 10:11'

const OPEN_ERROR = 'No pudimos abrir este checklist. Inténtalo de nuevo.'
const LOAD_ERROR = 'No pudimos cargar tus asignaciones. Inténtalo de nuevo.'
const UNCONFIRMED = 'No sabemos si el envío quedó registrado. Comprueba el envío antes de continuar: no se reenviará solo.'

const v1Row: VersionedPendingAssignment = {
  id: v1Id,
  title: 'Montacargas',
  area: 'vehicles',
  version: 3,
  dueOn: '2026-03-28',
  answerSchema: 1,
}

const v2Row: VersionedPendingAssignment = {
  id: v2Id,
  title: 'Bodega',
  area: 'premises',
  version: 2,
  dueOn: '2026-03-29',
  answerSchema: 2,
}

const v2Questions = [
  {
    id: questionId,
    prompt: 'Extintor',
    options: [
      { id: optionId, label: 'Conforme', outcome: 'favorable' as const },
      { id: secondOptionId, label: 'No conforme', outcome: 'unfavorable' as const },
    ],
  },
]

const storedAnswers: readonly VersionedStoredAnswer[] = [
  {
    question_id: questionId,
    option_id: optionId,
    prompt: 'Extintor',
    label: 'Conforme',
    outcome: 'favorable',
    credit: 'full',
    weight: 10,
    observation: null,
  },
]

function v1Opened(overrides: Partial<VersionedOpenedInspectionV1> = {}): VersionedOpenedInspectionV1 {
  return {
    answerSchema: 1,
    id: v1Id,
    title: 'Montacargas',
    area: 'vehicles',
    version: 3,
    dueOn: '2026-03-28',
    templateVersionId: v1TemplateId,
    items: ['Extintor', 'Señalización'],
    attemptId: null,
    submittedAt: null,
    ...overrides,
  }
}

function legacyOpened(overrides: Partial<OpenedInspection> = {}): OpenedInspection {
  const opened = v1Opened()
  return {
    id: opened.id,
    title: opened.title,
    area: opened.area,
    version: opened.version,
    dueOn: opened.dueOn,
    templateVersionId: opened.templateVersionId,
    items: opened.items,
    attemptId: opened.attemptId,
    submittedAt: opened.submittedAt,
    ...overrides,
  }
}

function v2Unsent(overrides: Partial<VersionedOpenedInspectionV2> = {}): VersionedOpenedInspectionV2 {
  return {
    answerSchema: 2,
    id: v2Id,
    title: 'Bodega',
    area: 'premises',
    version: 2,
    dueOn: '2026-03-29',
    templateVersionId: v2TemplateId,
    attemptId: null,
    submittedAt: null,
    questions: v2Questions,
    answers: null,
    auditResult: null,
    ...overrides,
  }
}

function v2Submitted(overrides: Partial<VersionedOpenedInspectionV2> = {}): VersionedOpenedInspectionV2 {
  return v2Unsent({
    attemptId: v2AttemptId,
    submittedAt,
    answers: storedAnswers,
    auditResult: null,
    ...overrides,
  })
}

type VersionedClient = Pick<VersionedInspectionsClient, 'listPending' | 'open' | 'submit'>
type LegacyClient = {
  open: InspectionsClient['open']
  submit?: InspectionsClient['submit']
  listPending?: InspectionsClient['listPending']
}
type PendingResult = Awaited<ReturnType<VersionedInspectionsClient['listPending']>>
type OpenResult = Awaited<ReturnType<VersionedInspectionsClient['open']>>
type LegacyFailureReason = Extract<InspectionsResult<unknown>, { ok: false }>['reason']

const pending = (data: readonly VersionedPendingAssignment[]): PendingResult => ({ ok: true, data })

function makeClients() {
  const listPending = vi.fn<VersionedInspectionsClient['listPending']>()
  const open = vi.fn<VersionedInspectionsClient['open']>()
  const submit = vi.fn<VersionedInspectionsClient['submit']>()
  const legacyListPending = vi.fn<InspectionsClient['listPending']>()
  const legacyOpen = vi.fn<InspectionsClient['open']>()
  const legacySubmit = vi.fn<InspectionsClient['submit']>()
  return {
    versioned: { listPending, open, submit },
    legacy: { listPending: legacyListPending, open: legacyOpen, submit: legacySubmit },
    legacyListPending,
    legacyOpen,
    legacySubmit,
  }
}

function tree(
  versioned: VersionedClient,
  legacy?: LegacyClient,
  nextScopeKey = scopeKey,
) {
  return (
    <VersionedAssignmentInbox
      client={versioned}
      inspections={legacy}
      scopeKey={nextScopeKey}
      now={() => today}
    />
  )
}

function renderInbox(
  versioned: VersionedClient,
  legacy?: LegacyClient,
  nextScopeKey = scopeKey,
) {
  return render(tree(versioned, legacy, nextScopeKey))
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function answerButton(item: string, label: string) {
  return within(screen.getByRole('radiogroup', { name: item })).getByRole('radio', { name: label })
}

async function answerV1Conforme(user: ReturnType<typeof userEvent.setup>) {
  await user.click(answerButton('Extintor', 'Conforme'))
  await user.click(answerButton('Señalización', 'Conforme'))
}

describe('VersionedAssignmentInbox', () => {
  it('lists mixed schema rows with pending-overdue affordances and opens schema 1 with its positional form', async () => {
    const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row, v2Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v1Opened() })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    expect(screen.getByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Vehículos · v3 · Vence el 2026-03-28')
    expect(within(items[0]).getByText('Vencida')).toBeInTheDocument()
    expect(items[1]).toHaveTextContent('Instalaciones · v2 · Vence el 2026-03-29')
    expect(within(items[1]).getByText('Vence pronto')).toBeInTheDocument()
    expect(legacyListPending).not.toHaveBeenCalled()

    await user.click(within(items[0]).getByRole('button', { name: 'Abrir Montacargas' }))

    expect(versioned.open).toHaveBeenCalledExactlyOnceWith(v1Id)
    expect(await screen.findByRole('heading', { level: 2, name: 'Montacargas' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(screen.getByText('Aún no se ha enviado.')).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Extintor' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Señalización' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver a la bandeja' })).toBeInTheDocument()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
    expect(versioned.submit).not.toHaveBeenCalled()
    expect(versioned.listPending).toHaveBeenCalledTimes(1)
  })

  it('submits schema 1 only through the legacy transport, reads it back there, and refreshes the versioned pending feed', async () => {
    const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending
      .mockResolvedValueOnce(pending([v1Row]))
      .mockResolvedValueOnce(pending([v2Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v1Opened() })
    legacySubmit.mockResolvedValue({ ok: true, data: { id: v1AttemptId } })
    legacyOpen.mockResolvedValue({
      ok: true,
      data: legacyOpened({ attemptId: v1AttemptId, submittedAt }),
    })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    await screen.findByText('Aún no se ha enviado.')
    await answerV1Conforme(user)
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(legacySubmit).toHaveBeenCalledExactlyOnceWith({
      assignmentId: v1Id,
      answers: [
        { result: 'conforme', observation: null },
        { result: 'conforme', observation: null },
      ],
    })
    expect(versioned.submit).not.toHaveBeenCalled()
    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(screen.getByRole('alert')).toHaveTextContent(`Enviada el ${TIME}`)
    expect(legacyOpen).toHaveBeenCalledExactlyOnceWith(v1Id)
    expect(versioned.open).toHaveBeenCalledExactlyOnceWith(v1Id)
    expect(versioned.listPending).toHaveBeenCalledTimes(2)
    expect(legacyListPending).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Abrir Montacargas' })).not.toBeInTheDocument()
    expect(versioned.listPending).toHaveBeenCalledTimes(2)
  })

  it('submits schema 2 only through the versioned transport and retries an uncertain send with read-only opens', async () => {
    const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v2Row]))
    versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted() })
    versioned.submit.mockResolvedValue({ ok: false, reason: 'unconfirmed' })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(versioned.submit).toHaveBeenCalledExactlyOnceWith({
      assignmentId: v2Id,
      answers: [{ question_id: questionId, option_id: optionId, observation: null }],
    })
    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(versioned.open.mock.calls).toEqual([[v2Id], [v2Id]])
    expect(legacyListPending).not.toHaveBeenCalled()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))

    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(versioned.open.mock.calls).toEqual([[v2Id], [v2Id], [v2Id]])
    expect(legacyListPending).not.toHaveBeenCalled()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(`Enviada el ${TIME}`)
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
  })

  it.each(['unsupported', 'unauthorized'] as const)(
    'reports a %s pending failure without probing the legacy transport',
    async (reason) => {
      const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
      versioned.listPending
        .mockResolvedValueOnce({ ok: false, reason })
        .mockResolvedValueOnce(pending([v1Row]))
      renderInbox(versioned, legacy)
      const user = userEvent.setup()

      expect(await screen.findByText(LOAD_ERROR)).toBeInTheDocument()
      expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
      expect(legacyListPending).not.toHaveBeenCalled()
      expect(legacyOpen).not.toHaveBeenCalled()
      expect(legacySubmit).not.toHaveBeenCalled()

      await user.click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
      expect(await screen.findByText('Montacargas')).toBeInTheDocument()
      expect(versioned.listPending).toHaveBeenCalledTimes(2)
      expect(legacyListPending).not.toHaveBeenCalled()
    },
  )

  it('reports an unsupported open failure without falling back to legacy open', async () => {
    const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row]))
    versioned.open.mockResolvedValue({ ok: false, reason: 'unsupported' })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))

    expect(await screen.findByText(OPEN_ERROR)).toBeInTheDocument()
    expect(versioned.open).toHaveBeenCalledExactlyOnceWith(v1Id)
    expect(legacyListPending).not.toHaveBeenCalled()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByText('Aún no se ha enviado.')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    expect(screen.getByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
    expect(screen.queryByText(OPEN_ERROR)).not.toBeInTheDocument()
  })

  it.each([
    {
      name: 'foreign assignment',
      row: v1Row,
      opened: v1Opened({ id: otherId }),
    },
    {
      name: 'schema mismatch',
      row: v2Row,
      opened: v1Opened({
        id: v2Id,
        title: 'Bodega',
        area: 'premises',
        version: 2,
        dueOn: '2026-03-29',
      }),
    },
    {
      name: 'pinned version mismatch',
      row: v2Row,
      opened: v2Unsent({ version: 3 }),
    },
    {
      name: 'pending metadata mismatch',
      row: v2Row,
      opened: v2Unsent({ title: 'Otra bodega' }),
    },
  ])(
    'rejects a $name open without rendering a detail or calling the legacy transport',
    async ({ row, opened }: { row: VersionedPendingAssignment; opened: VersionedOpenedInspection }) => {
      const { versioned, legacy, legacyOpen, legacySubmit } = makeClients()
      versioned.listPending.mockResolvedValue(pending([row]))
      versioned.open.mockResolvedValue({ ok: true, data: opened })
      renderInbox(versioned, legacy)
      const user = userEvent.setup()

      await user.click(await screen.findByRole('button', { name: `Abrir ${row.title}` }))

      expect(await screen.findByText(OPEN_ERROR)).toBeInTheDocument()
      expect(versioned.open).toHaveBeenCalledExactlyOnceWith(row.id)
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
      expect(screen.queryByText('Aún no se ha enviado.')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
      expect(legacyOpen).not.toHaveBeenCalled()
      expect(legacySubmit).not.toHaveBeenCalled()
      expect(versioned.submit).not.toHaveBeenCalled()
    },
  )

  it('renders an opened schema 1 read-only when no legacy transport is mounted', async () => {
    const { versioned } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v1Opened() })
    renderInbox(versioned)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))

    expect(await screen.findByRole('heading', { level: 2, name: 'Montacargas' }))
      .toBeInTheDocument()
    expect(screen.getByText('Extintor')).toBeInTheDocument()
    expect(screen.getByText('Señalización')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(versioned.submit).not.toHaveBeenCalled()
  })

  it('keeps the schema 2 detail and draft mounted when only the legacy transport changes', async () => {
    const { versioned, legacy } = makeClients()
    const replacement = makeClients()
    versioned.listPending.mockResolvedValue(pending([v2Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v2Unsent() })
    const view = renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Bodega' })).toBeInTheDocument()
    await user.click(answerButton('Extintor', 'Conforme'))

    view.rerender(tree(versioned, replacement.legacy))

    expect(answerButton('Extintor', 'Conforme')).toBeChecked()
    expect(versioned.listPending).toHaveBeenCalledTimes(1)
    expect(versioned.open).toHaveBeenCalledTimes(1)
    expect(replacement.legacyListPending).not.toHaveBeenCalled()
    expect(replacement.legacyOpen).not.toHaveBeenCalled()
    expect(replacement.legacySubmit).not.toHaveBeenCalled()
  })

  it('ignores an earlier pending response that finishes after a newer one', async () => {
    const { versioned, legacy } = makeClients()
    const first = deferred<PendingResult>()
    const second = deferred<PendingResult>()
    versioned.listPending
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
    expect(versioned.listPending).toHaveBeenCalledTimes(2)
    await act(async () => { second.resolve(pending([v2Row])) })
    expect(await screen.findByText('Bodega')).toBeInTheDocument()

    await act(async () => { first.resolve(pending([v1Row])) })
    expect(screen.getByText('Bodega')).toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
  })

  it('ignores an open response that arrives after returning to the list', async () => {
    const { versioned, legacy, legacyOpen } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row]))
    const pendingOpen = deferred<OpenResult>()
    versioned.open.mockImplementationOnce(() => pendingOpen.promise)
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    expect(screen.getByRole('status')).toHaveTextContent('Abriendo checklist…')
    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))

    await act(async () => { pendingOpen.resolve({ ok: true, data: v1Opened() }) })
    expect(screen.queryByText('Aún no se ha enviado.')).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
    expect(legacyOpen).not.toHaveBeenCalled()
  })

  it('clears the selection and ignores stale responses when the versioned client changes', async () => {
    const first = makeClients()
    first.versioned.listPending.mockResolvedValue(pending([v1Row]))
    const pendingOpen = deferred<OpenResult>()
    first.versioned.open.mockImplementationOnce(() => pendingOpen.promise)
    const second = makeClients()
    second.versioned.listPending.mockResolvedValue(pending([v2Row]))
    const view = renderInbox(first.versioned, first.legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    expect(screen.getByRole('status')).toHaveTextContent('Abriendo checklist…')
    view.rerender(tree(second.versioned, first.legacy))

    expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Volver a la bandeja' })).not.toBeInTheDocument()
    expect(second.versioned.listPending).toHaveBeenCalledTimes(1)
    expect(second.versioned.open).not.toHaveBeenCalled()

    await act(async () => { pendingOpen.resolve({ ok: true, data: v1Opened() }) })
    expect(screen.queryByRole('heading', { level: 2, name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByText('Aún no se ha enviado.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
    expect(first.versioned.open).toHaveBeenCalledExactlyOnceWith(v1Id)
    expect(first.versioned.open).toHaveBeenCalledTimes(1)
  })

  it('clears the schema 2 detail and its draft when the parent scope key changes', async () => {
    const { versioned, legacy } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v2Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v2Unsent() })
    const view = renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Bodega' })).toBeInTheDocument()
    await user.click(answerButton('Extintor', 'Conforme'))
    expect(answerButton('Extintor', 'Conforme')).toBeChecked()

    view.rerender(tree(versioned, legacy, 'worker-2:session-2:inbox'))

    expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Volver a la bandeja' })).not.toBeInTheDocument()
    expect(versioned.listPending).toHaveBeenCalledTimes(2)
    expect(versioned.open).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Abrir Bodega' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Bodega' })).toBeInTheDocument()
    expect(answerButton('Extintor', 'Conforme')).not.toBeChecked()
    expect(versioned.open).toHaveBeenCalledTimes(2)
  })

  it('ignores an open that resolves after the parent scope key changes', async () => {
    const { versioned, legacy } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row]))
    const pendingOpen = deferred<OpenResult>()
    versioned.open.mockImplementationOnce(() => pendingOpen.promise)
    const view = renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    view.rerender(tree(versioned, legacy, 'worker-2:session-2:inbox'))
    expect(await screen.findByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()

    await act(async () => { pendingOpen.resolve({ ok: true, data: v1Opened() }) })
    expect(screen.queryByRole('heading', { level: 2, name: 'Montacargas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Volver a la bandeja' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
    expect(versioned.open).toHaveBeenCalledTimes(1)
  })

  it('retains an unresolved versioned send across back, refresh and reopen without allowing a second POST', async () => {
    const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v2Row]))
    versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted() })
    const pendingSubmit = deferred<Awaited<ReturnType<VersionedInspectionsClient['submit']>>>()
    versioned.submit.mockImplementationOnce(() => pendingSubmit.promise)
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')

    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(screen.getByRole('button', { name: 'Actualizar bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))

    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Volver a la bandeja' })).toBeInTheDocument()
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(versioned.open).toHaveBeenCalledTimes(2)
    expect(legacyListPending).not.toHaveBeenCalled()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    await waitFor(() => expect(versioned.open).toHaveBeenCalledTimes(3))
    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(versioned.submit).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))

    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(await screen.findByRole('heading', { level: 2, name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(versioned.open).toHaveBeenCalledTimes(4)
    expect(legacyListPending).not.toHaveBeenCalled()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()

    await act(async () => { pendingSubmit.resolve({ ok: true, data: { id: v2AttemptId } }) })
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(screen.getByText(TIME)).toBeInTheDocument()
  })

  it('requires exact pinned identity, version and acknowledged attempt id before confirming a reopened send', async () => {
    const { versioned, legacy, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v2Row]))
    versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ attemptId: otherAttemptId }) })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ version: 3 }) })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ templateVersionId: otherTemplateId }) })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ attemptId: v2AttemptId }) })
    versioned.submit.mockResolvedValue({ ok: true, data: { id: v2AttemptId } })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(versioned.open).toHaveBeenCalledTimes(2)
    expect(versioned.submit).toHaveBeenCalledExactlyOnceWith({
      assignmentId: v2Id,
      answers: [{ question_id: questionId, option_id: optionId, observation: null }],
    })

    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(versioned.open).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()

    for (const callCount of [4, 5, 6]) {
      await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
      await waitFor(() => expect(versioned.open).toHaveBeenCalledTimes(callCount))
      expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
        .not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
      expect(versioned.submit).toHaveBeenCalledTimes(1)
    }

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(versioned.open).toHaveBeenCalledTimes(7)
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
  })

  it('retains a confirmed versioned guard across same-scope client replacement until an exact read-back', async () => {
    const first = makeClients()
    const second = makeClients()
    const replacementSubmittedAt = new Date(2026, 11, 12, 11, 22).toISOString()
    const replacementTime = '12/12/2026 11:22'
    first.versioned.listPending.mockResolvedValue(pending([v2Row]))
    second.versioned.listPending.mockResolvedValue(pending([v2Row]))
    first.versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted() })
    first.versioned.submit.mockResolvedValue({ ok: true, data: { id: v2AttemptId } })
    second.versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: false, reason: 'unsupported' })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ attemptId: otherAttemptId }) })
      .mockResolvedValueOnce({
        ok: true,
        data: v2Submitted({ attemptId: v2AttemptId, submittedAt: replacementSubmittedAt }),
      })
    const view = renderInbox(first.versioned, first.legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(first.versioned.submit).toHaveBeenCalledTimes(1)
    expect(first.versioned.open).toHaveBeenCalledTimes(2)

    view.rerender(tree(second.versioned, second.legacy))
    expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
    expect(screen.queryByText(TIME)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(second.versioned.listPending).toHaveBeenCalledTimes(1)
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Abrir Bodega' }))

    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(screen.queryByText(TIME)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
      .not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(second.versioned.open).toHaveBeenCalledExactlyOnceWith(v2Id)
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    await waitFor(() => expect(second.versioned.open).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.getByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(second.versioned.open).toHaveBeenLastCalledWith(v2Id)
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    await waitFor(() => expect(second.versioned.open).toHaveBeenCalledTimes(3))
    expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.getByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    expect(await screen.findByText(replacementTime)).toHaveAttribute(
      'dateTime',
      replacementSubmittedAt,
    )
    expect(await screen.findByRole('heading', { level: 2, name: 'Bodega' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
    expect(second.versioned.open).toHaveBeenCalledTimes(4)
    expect(first.versioned.open).toHaveBeenCalledTimes(2)
    expect(first.versioned.submit).toHaveBeenCalledTimes(1)
    expect(second.versioned.submit).not.toHaveBeenCalled()
    expect(second.legacyOpen).not.toHaveBeenCalled()
    expect(second.legacySubmit).not.toHaveBeenCalled()
  })

  it('retains an unresolved versioned guard across same-scope client replacement and never shows the old result', async () => {
    const first = makeClients()
    const second = makeClients()
    const pendingReadback = deferred<OpenResult>()
    first.versioned.listPending.mockResolvedValue(pending([v2Row]))
    second.versioned.listPending.mockResolvedValue(pending([v2Row]))
    first.versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockImplementationOnce(() => pendingReadback.promise)
    first.versioned.submit.mockResolvedValue({ ok: true, data: { id: v2AttemptId } })
    second.versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ attemptId: otherAttemptId }) })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted({ attemptId: v2AttemptId }) })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
    const view = renderInbox(first.versioned, first.legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    await waitFor(() => expect(first.versioned.open).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('status'))
      .toHaveTextContent('Comprobando si el envío quedó registrado…')
    expect(first.versioned.submit).toHaveBeenCalledTimes(1)

    view.rerender(tree(second.versioned, second.legacy))
    expect(await screen.findByRole('button', { name: 'Abrir Bodega' })).toBeInTheDocument()
    expect(second.versioned.listPending).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByText(TIME)).not.toBeInTheDocument()
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Abrir Bodega' }))
    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(screen.queryByText(TIME)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(second.versioned.open).toHaveBeenCalledExactlyOnceWith(v2Id)
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await act(async () => {
      pendingReadback.resolve({ ok: true, data: v2Submitted({ attemptId: v2AttemptId }) })
    })
    expect(screen.getByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByText(TIME)).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
      .not.toBeInTheDocument()
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    await waitFor(() => expect(second.versioned.open).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.getByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByText(TIME)).not.toBeInTheDocument()
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
    expect(second.versioned.open).toHaveBeenCalledTimes(3)
    expect(second.versioned.submit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))

    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado de la inspección' }))
      .not.toBeInTheDocument()
    expect(second.versioned.open).toHaveBeenCalledTimes(4)
    expect(first.versioned.submit).toHaveBeenCalledTimes(1)
    expect(second.versioned.submit).not.toHaveBeenCalled()
    expect(second.legacyOpen).not.toHaveBeenCalled()
    expect(second.legacySubmit).not.toHaveBeenCalled()
  })

  it('keeps a newer v2 marker when an old scope write settles as rejected', async () => {
    const { versioned, legacy } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v2Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v2Unsent() })
    const oldSubmit = deferred<Awaited<ReturnType<VersionedInspectionsClient['submit']>>>()
    const newSubmit = deferred<Awaited<ReturnType<VersionedInspectionsClient['submit']>>>()
    versioned.submit
      .mockImplementationOnce(() => oldSubmit.promise)
      .mockImplementationOnce(() => newSubmit.promise)
    const view = renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(versioned.submit).toHaveBeenCalledTimes(1)

    view.rerender(tree(versioned, legacy, 'worker-2:session-2:inbox'))
    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(versioned.submit).toHaveBeenCalledTimes(2)

    await act(async () => { oldSubmit.resolve({ ok: false, reason: 'invalid' }) })
    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))

    expect(await screen.findByText(UNCONFIRMED)).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(versioned.submit).toHaveBeenCalledTimes(2)
  })

  it('does not let a stale v1 write in an old scope release a newer scope marker for the same assignment', async () => {
    const { versioned, legacy, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v1Opened() })
    const oldSubmit = deferred<Awaited<ReturnType<InspectionsClient['submit']>>>()
    const newSubmit = deferred<Awaited<ReturnType<InspectionsClient['submit']>>>()
    legacySubmit
      .mockImplementationOnce(() => oldSubmit.promise)
      .mockImplementationOnce(() => newSubmit.promise)
    legacyOpen.mockResolvedValue({ ok: true, data: legacyOpened() })
    const view = renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    await screen.findByText('Aún no se ha enviado.')
    await answerV1Conforme(user)
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')
    expect(legacySubmit).toHaveBeenCalledTimes(1)

    view.rerender(tree(versioned, legacy, 'worker-2:session-2:inbox'))
    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    await screen.findByText('Aún no se ha enviado.')
    await answerV1Conforme(user)
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(legacySubmit).toHaveBeenCalledTimes(2)

    await act(async () => { oldSubmit.resolve({ ok: false, reason: 'invalid' }) })
    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))

    expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
    expect(legacySubmit).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    await waitFor(() => expect(legacyOpen).toHaveBeenCalledExactlyOnceWith(v1Id))
    expect(legacySubmit).toHaveBeenCalledTimes(2)
  })

  it('keeps the v1 send lock across reopening when the legacy transport changes mid-send', async () => {
    const { versioned, legacy, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending.mockResolvedValue(pending([v1Row]))
    versioned.open.mockResolvedValue({ ok: true, data: v1Opened() })
    const pendingSubmit = deferred<Awaited<ReturnType<InspectionsClient['submit']>>>()
    legacySubmit.mockImplementationOnce(() => pendingSubmit.promise)
    const nextOpen = vi.fn<InspectionsClient['open']>()
      .mockResolvedValue({ ok: true, data: legacyOpened() })
    const nextLegacy: LegacyClient = { open: nextOpen }
    const view = renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    await screen.findByText('Aún no se ha enviado.')
    await answerV1Conforme(user)
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
    expect(screen.getByRole('status')).toHaveTextContent('Enviando inspección…')
    expect(legacyOpen).not.toHaveBeenCalled()

    view.rerender(tree(versioned, nextLegacy))
    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))

    expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
    expect(legacySubmit).toHaveBeenCalledTimes(1)
    expect(versioned.open).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))
    expect(nextOpen).toHaveBeenCalledExactlyOnceWith(v1Id)
    expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
    expect(legacySubmit).toHaveBeenCalledTimes(1)
    expect(legacyOpen).not.toHaveBeenCalled()
  })

  it('classifies every v2 submit failure through the shared release predicate', async () => {
    const releaseByReason: Record<VersionedInspectionsFailureReason, boolean> = {
      invalid: true,
      stale: true,
      'wrong-lane': true,
      unconfirmed: false,
      'already-submitted': false,
      unauthorized: false,
      unsupported: false,
    }
    const cases: [VersionedInspectionsFailureReason, boolean][] = [
      ...Object.entries(releaseByReason) as [VersionedInspectionsFailureReason, boolean][],
      ['rate-limited' as VersionedInspectionsFailureReason, false],
    ]
    const user = userEvent.setup()

    for (const [reason, releases] of cases) {
      const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
      versioned.listPending.mockResolvedValue(pending([v2Row]))
      versioned.open.mockResolvedValue({ ok: true, data: v2Unsent() })
      versioned.submit.mockResolvedValue({ ok: false, reason })
      const view = renderInbox(versioned, legacy)

      await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
      await screen.findByText('Aún no se ha enviado.')
      await user.click(answerButton('Extintor', 'Conforme'))
      await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
      await waitFor(() => expect(versioned.submit).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())

      await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
      await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))

      if (releases) {
        expect(await screen.findByText('Aún no se ha enviado.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
      } else {
        expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
        expect(screen.getByText(UNCONFIRMED)).toBeInTheDocument()
        expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
      }
      expect(versioned.submit).toHaveBeenCalledTimes(1)
      expect(legacyListPending).not.toHaveBeenCalled()
      expect(legacyOpen).not.toHaveBeenCalled()
      expect(legacySubmit).not.toHaveBeenCalled()
      view.unmount()
    }
  })

  it('classifies every legacy submit failure through the shared release predicate', async () => {
    const releaseByReason: Record<LegacyFailureReason, boolean> = {
      invalid: true,
      stale: true,
      unauthorized: false,
      'already-submitted': false,
      unconfirmed: false,
    }
    const cases: [LegacyFailureReason, boolean][] = [
      ...Object.entries(releaseByReason) as [LegacyFailureReason, boolean][],
      ['rate-limited' as LegacyFailureReason, false],
    ]
    const user = userEvent.setup()

    for (const [reason, releases] of cases) {
      const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
      versioned.listPending.mockResolvedValue(pending([v1Row]))
      versioned.open.mockResolvedValue({ ok: true, data: v1Opened() })
      legacySubmit.mockResolvedValue({ ok: false, reason })
      legacyOpen.mockResolvedValue({ ok: true, data: legacyOpened() })
      const view = renderInbox(versioned, legacy)

      await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
      await screen.findByText('Aún no se ha enviado.')
      await answerV1Conforme(user)
      await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))
      await waitFor(() => expect(legacySubmit).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())

      await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
      await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))

      if (releases) {
        expect(await screen.findByText('Aún no se ha enviado.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeEnabled()
        expect(screen.queryByRole('button', { name: 'Comprobar envío' })).not.toBeInTheDocument()
      } else {
        expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
        expect(screen.getByRole('button', { name: 'Enviar inspección' })).toBeDisabled()
      }
      expect(legacySubmit).toHaveBeenCalledTimes(1)
      expect(versioned.submit).not.toHaveBeenCalled()
      expect(legacyListPending).not.toHaveBeenCalled()
      view.unmount()
    }
  })

  it('refreshes pending once after schema-2 confirmation and removes the completed row', async () => {
    const { versioned, legacy, legacyListPending, legacyOpen, legacySubmit } = makeClients()
    const refreshRead = deferred<PendingResult>()
    versioned.listPending
      .mockResolvedValueOnce(pending([v2Row, v1Row]))
      .mockImplementationOnce(() => refreshRead.promise)
    versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted() })
    versioned.submit.mockResolvedValue({ ok: true, data: { id: v2AttemptId } })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    await waitFor(() => expect(versioned.listPending).toHaveBeenCalledTimes(2))
    expect(screen.getByText(TIME)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
    expect(versioned.submit).toHaveBeenCalledTimes(1)

    await act(async () => { refreshRead.resolve(pending([v1Row])) })
    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))

    expect(await screen.findByRole('button', { name: 'Abrir Montacargas' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Abrir Bodega' })).not.toBeInTheDocument()
    expect(versioned.listPending).toHaveBeenCalledTimes(2)
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(legacyListPending).not.toHaveBeenCalled()
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
  })

  it('keeps the confirmed schema-2 send guard when the stale pending row returns', async () => {
    const { versioned, legacy, legacyOpen, legacySubmit } = makeClients()
    versioned.listPending
      .mockResolvedValueOnce(pending([v2Row]))
      .mockResolvedValueOnce(pending([v2Row]))
    versioned.open
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted() })
      .mockResolvedValueOnce({ ok: true, data: v2Unsent() })
      .mockResolvedValueOnce({ ok: true, data: v2Submitted() })
    versioned.submit.mockResolvedValue({ ok: true, data: { id: v2AttemptId } })
    renderInbox(versioned, legacy)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))
    await screen.findByText('Aún no se ha enviado.')
    await user.click(answerButton('Extintor', 'Conforme'))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    await waitFor(() => expect(versioned.listPending).toHaveBeenCalledTimes(2))
    await user.click(screen.getByRole('button', { name: 'Volver a la bandeja' }))
    await user.click(await screen.findByRole('button', { name: 'Abrir Bodega' }))

    expect(await screen.findByRole('button', { name: 'Comprobar envío' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(UNCONFIRMED)
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enviar inspección' })).not.toBeInTheDocument()
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(versioned.listPending).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Comprobar envío' }))

    expect(await screen.findByText(TIME)).toHaveAttribute('dateTime', submittedAt)
    expect(screen.getByRole('region', { name: 'Resultado de la inspección' }))
      .toHaveTextContent('Extintor: Conforme')
    expect(versioned.submit).toHaveBeenCalledTimes(1)
    expect(versioned.listPending).toHaveBeenCalledTimes(2)
    expect(legacyOpen).not.toHaveBeenCalled()
    expect(legacySubmit).not.toHaveBeenCalled()
  })
})
