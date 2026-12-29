import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  AssignmentsClient,
  VersionedAssignmentWorker,
  VersionedAssignmentsClient,
  VersionedPublishedAssignment,
} from '../features/assignments'
import type { ActiveSessionState } from '../features/auth'
import type {
  InspectionHistoryAttempt,
  InspectionHistoryClient,
  InspectionHistoryDetailClient,
  InspectionsClient,
  OpenedInspection,
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryAttemptV2,
  VersionedInspectionHistoryClient,
  VersionedInspectionHistoryDetailClient,
  VersionedInspectionsClient,
  VersionedOpenedInspectionV1,
  VersionedPendingAssignment,
  VersionedStoredAnswer,
} from '../features/inspections'
import type {
  TemplatesClient,
  VersionedAnswerDefinition,
  VersionedTemplateMetadata,
  VersionedTemplateVersion,
  VersionedTemplatesClient,
} from '../features/templates'
import { createFakeAuthClient } from '../test/fakeAuthClient'
import { AppRoutes } from './AppRoutes'
import type { AppServices } from './services/appServices'

type AuthenticatedSession = Extract<ActiveSessionState, { status: 'authenticated' }>

const adminState: AuthenticatedSession = {
  status: 'authenticated',
  userId: 'admin-1',
  role: 'admin',
}
const workerState: AuthenticatedSession = {
  status: 'authenticated',
  userId: 'worker-1',
  role: 'worker',
}

const workerId = '44444444-4444-4444-8444-444444444444'
const assignmentId = '99999999-9999-4999-8999-999999999999'
const v1AssignmentId = '11111111-1111-4111-8111-111111111111'
const v2AssignmentId = '22222222-2222-4222-8222-222222222222'
const v1AttemptId = '33333333-3333-4333-8333-333333333333'
const v2AttemptId = '55555555-5555-4555-8555-555555555555'
const v1TemplateVersionId = '66666666-6666-4666-8666-666666666666'
const v2TemplateVersionId = '77777777-7777-4777-8777-777777777777'
const questionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const optionId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const submittedAt = '2026-07-10T16:00:00Z'
const versionedTemplateId = '12121212-1212-4121-8121-121212121212'
const versionedTemplateVersionId = '23232323-2323-4232-8232-232323232323'
const versionedTemplateRevisionId = '34343434-3434-4343-8343-343434343434'
const versionedPublishedAt = '2026-12-09T10:00:00Z'
const versionedAssignmentVersionId = '56565656-5656-4565-8565-565656565656'
const versionedCreatedAssignmentId = '67676767-6767-4676-8676-676767676767'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const legacyHistoryAttempt: InspectionHistoryAttempt = {
  workerId,
  assignmentId,
  attemptId: v1AttemptId,
  attemptNo: 1,
  templateVersionId: v1TemplateVersionId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 3,
  items: ['Baliza', 'Freno'],
  answers: [
    { result: 'conforme', observation: null },
    { result: 'no_conforme', observation: 'Ajustar freno' },
  ],
  status: 'submitted',
  submittedAt: '2026-01-10T15:00:00Z',
}

const legacyVersionedAttempt: VersionedInspectionHistoryAttemptV1 = {
  ...legacyHistoryAttempt,
  answerSchema: 1,
  auditResult: null,
}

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

const versionedHistoryAttempt: VersionedInspectionHistoryAttemptV2 = {
  workerId,
  assignmentId,
  attemptId: v2AttemptId,
  attemptNo: 2,
  templateVersionId: v2TemplateVersionId,
  title: 'Bodega configurable',
  area: 'premises',
  version: 4,
  items: ['Extintor'],
  answers: storedAnswers,
  status: 'submitted',
  submittedAt,
  answerSchema: 2,
  auditResult: {
    earned_points: 10,
    max_points: 10,
    passing_percent: 80,
    percentage: 100,
    verdict: 'passed',
  },
}

const v1Assignment: VersionedPendingAssignment = {
  id: v1AssignmentId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  dueOn: '2026-12-12',
  answerSchema: 1,
}

const v2Assignment: VersionedPendingAssignment = {
  id: v2AssignmentId,
  title: 'Bodega',
  area: 'premises',
  version: 1,
  dueOn: '2026-12-13',
  answerSchema: 2,
}

const openedV1: VersionedOpenedInspectionV1 = {
  answerSchema: 1,
  id: v1AssignmentId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  dueOn: '2026-12-12',
  templateVersionId: v1TemplateVersionId,
  items: ['Extintor'],
  attemptId: null,
  submittedAt: null,
}

const submittedV1: OpenedInspection = {
  id: openedV1.id,
  title: openedV1.title,
  area: openedV1.area,
  version: openedV1.version,
  dueOn: openedV1.dueOn,
  templateVersionId: openedV1.templateVersionId,
  items: openedV1.items,
  attemptId: v1AttemptId,
  submittedAt,
}

const versionedDefinition: VersionedAnswerDefinition = {
  default_options: [
    { id: optionId, label: 'Conforme', outcome: 'favorable', credit: 'full' },
  ],
  questions: [
    { id: questionId, prompt: 'Extintor', weight: 10 },
  ],
  audit: { enabled: true, passing_percent: 80 },
}

const versionedDraftMetadata: VersionedTemplateMetadata = {
  id: versionedTemplateVersionId,
  templateId: versionedTemplateId,
  version: 2,
  title: 'Montacargas configurable',
  area: 'vehicles',
  publishedAt: null,
  answerSchema: 2,
  draftRevision: versionedTemplateRevisionId,
}

const versionedDraftVersion: VersionedTemplateVersion = {
  id: versionedTemplateVersionId,
  templateId: versionedTemplateId,
  version: 2,
  title: 'Montacargas configurable',
  area: 'vehicles',
  items: ['Extintor'],
  publishedAt: null,
  draftRevision: versionedTemplateRevisionId,
  definition: versionedDefinition,
}

const versionedPublishedVersion: VersionedTemplateVersion = {
  ...versionedDraftVersion,
  publishedAt: versionedPublishedAt,
  draftRevision: null,
}

const versionedPublishedAssignment: VersionedPublishedAssignment = {
  id: versionedAssignmentVersionId,
  templateId: versionedTemplateId,
  version: 2,
  title: 'Montacargas configurable',
  area: 'vehicles',
  publishedAt: versionedPublishedAt,
  answerSchema: 2,
}

const versionedAssignmentWorker: VersionedAssignmentWorker = {
  id: workerId,
  email: 'ana@example.test',
}

function createServices({
  versioned = false,
  versionedAdministration = false,
}: { versioned?: boolean; versionedAdministration?: boolean } = {}) {
  const templatesList = vi.fn<TemplatesClient['list']>(async () => ({ ok: true, data: [] }))
  const templatesSaveDraft = vi.fn<TemplatesClient['saveDraft']>()
  const templatesPublish = vi.fn<TemplatesClient['publish']>()
  const assignmentsListPublished = vi.fn<AssignmentsClient['listPublished']>(
    async () => ({ ok: true, data: [] }),
  )
  const assignmentsListWorkers = vi.fn<AssignmentsClient['listWorkers']>(
    async () => ({ ok: true, data: [] }),
  )
  const assignmentsCreate = vi.fn<AssignmentsClient['create']>()
  const assignmentsListMine = vi.fn<AssignmentsClient['listMine']>(
    async () => ({ ok: true, data: [] }),
  )
  const inspectionsListPending = vi.fn<InspectionsClient['listPending']>(
    async () => ({ ok: true, data: [] }),
  )
  const inspectionsOpen = vi.fn<InspectionsClient['open']>(
    async () => ({ ok: false, reason: 'stale' }),
  )
  const inspectionsSubmit = vi.fn<InspectionsClient['submit']>(
    async () => ({ ok: false, reason: 'unconfirmed' }),
  )
  const historyList = vi.fn<InspectionHistoryClient['list']>(
    async () => ({ ok: true, data: [] }),
  )
  const historyRead = vi.fn<InspectionHistoryDetailClient['read']>(
    async () => ({ ok: false, reason: 'missing' }),
  )
  const versionedHistoryList = vi.fn<VersionedInspectionHistoryClient['list']>(
    async () => ({ ok: true, data: [] }),
  )
  const versionedHistoryRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>(
    async () => ({ ok: false, reason: 'missing' }),
  )
  const versionedWorkerListPending = vi.fn<VersionedInspectionsClient['listPending']>(
    async () => ({ ok: true, data: [] }),
  )
  const versionedWorkerOpen = vi.fn<VersionedInspectionsClient['open']>(
    async () => ({ ok: false, reason: 'stale' }),
  )
  const versionedWorkerSubmit = vi.fn<VersionedInspectionsClient['submit']>(
    async () => ({ ok: false, reason: 'unconfirmed' }),
  )
  const versionedTemplatesList = vi.fn<VersionedTemplatesClient['list']>(
    async () => ({ ok: true, data: [] }),
  )
  const versionedTemplatesRead = vi.fn<VersionedTemplatesClient['read']>()
  const versionedTemplatesSaveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
  const versionedTemplatesPublish = vi.fn<VersionedTemplatesClient['publish']>()
  const versionedAssignmentsListPublished = vi.fn<VersionedAssignmentsClient['listPublished']>(
    async () => ({ ok: true, data: [] }),
  )
  const versionedAssignmentsListWorkers = vi.fn<VersionedAssignmentsClient['listWorkers']>(
    async () => ({ ok: true, data: [] }),
  )
  const versionedAssignmentsCreate = vi.fn<VersionedAssignmentsClient['create']>()
  const services: AppServices = {
    auth: createFakeAuthClient(),
    templates: {
      list: templatesList,
      saveDraft: templatesSaveDraft,
      publish: templatesPublish,
    },
    assignments: {
      listPublished: assignmentsListPublished,
      listWorkers: assignmentsListWorkers,
      create: assignmentsCreate,
      listMine: assignmentsListMine,
    },
    inspections: {
      listPending: inspectionsListPending,
      open: inspectionsOpen,
      submit: inspectionsSubmit,
    },
    inspectionHistory: { list: historyList, read: historyRead },
    ...(versioned ? {
      versionedInspections: {
        worker: {
          listPending: versionedWorkerListPending,
          open: versionedWorkerOpen,
          submit: versionedWorkerSubmit,
        },
        history: {
          list: versionedHistoryList,
          read: versionedHistoryRead,
        },
      },
    } : {}),
    ...(versionedAdministration ? {
      versionedAdministration: {
        templates: {
          list: versionedTemplatesList,
          read: versionedTemplatesRead,
          saveDraft: versionedTemplatesSaveDraft,
          publish: versionedTemplatesPublish,
        },
        assignments: {
          listPublished: versionedAssignmentsListPublished,
          listWorkers: versionedAssignmentsListWorkers,
          create: versionedAssignmentsCreate,
        },
      },
    } : {}),
  }
  return {
    services,
    templatesList,
    templatesSaveDraft,
    templatesPublish,
    assignmentsListPublished,
    assignmentsListWorkers,
    assignmentsCreate,
    assignmentsListMine,
    inspectionsListPending,
    inspectionsOpen,
    inspectionsSubmit,
    historyList,
    historyRead,
    versionedHistoryList,
    versionedHistoryRead,
    versionedWorkerListPending,
    versionedWorkerOpen,
    versionedWorkerSubmit,
    versionedTemplatesList,
    versionedTemplatesRead,
    versionedTemplatesSaveDraft,
    versionedTemplatesPublish,
    versionedAssignmentsListPublished,
    versionedAssignmentsListWorkers,
    versionedAssignmentsCreate,
  }
}

function tree(services: AppServices, state: AuthenticatedSession, path: string) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes state={state} services={services} />
    </MemoryRouter>
  )
}

function renderRoutes(services: AppServices, state: AuthenticatedSession, path = '/') {
  return render(tree(services, state, path))
}

describe('AppRoutes adapter composition', () => {
  it('keeps the default route map on v1 adapters when versioned services are absent', async () => {
    const admin = createServices()
    admin.historyList.mockResolvedValue({ ok: true, data: [legacyHistoryAttempt] })
    const adminView = renderRoutes(admin.services, adminState, '/inspecciones?area=vehicles')

    expect(await screen.findByRole('heading', { name: 'Historial de inspecciones' }))
      .toBeInTheDocument()
    expect(admin.historyList).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles' })
    adminView.unmount()

    const worker = createServices()
    renderRoutes(worker.services, workerState, '/bandeja')
    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    await waitFor(() => expect(worker.inspectionsListPending).toHaveBeenCalledTimes(1))
    expect(worker.assignmentsListMine).not.toHaveBeenCalled()
  })

  it('wires the opt-in worker inbox to the versioned mixed feed and v1 transport only for schema 1', async () => {
    const fakes = createServices({ versioned: true })
    fakes.versionedWorkerListPending.mockResolvedValue({
      ok: true,
      data: [v1Assignment, v2Assignment],
    })
    fakes.versionedWorkerOpen.mockResolvedValue({ ok: true, data: openedV1 })
    fakes.inspectionsOpen.mockResolvedValue({ ok: true, data: submittedV1 })
    fakes.inspectionsSubmit.mockResolvedValue({ ok: true, data: { id: v1AttemptId } })
    renderRoutes(fakes.services, workerState, '/bandeja')
    const user = userEvent.setup()

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Montacargas')
    expect(items[1]).toHaveTextContent('Bodega')
    expect(fakes.versionedWorkerListPending).toHaveBeenCalledTimes(1)
    expect(fakes.assignmentsListMine).not.toHaveBeenCalled()
    expect(fakes.inspectionsListPending).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Abrir Montacargas' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Montacargas' }))
      .toBeInTheDocument()
    expect(fakes.versionedWorkerOpen).toHaveBeenCalledExactlyOnceWith(v1Assignment.id)
    expect(fakes.inspectionsOpen).not.toHaveBeenCalled()
    const radiogroup = screen.getByRole('radiogroup', { name: 'Extintor' })
    await user.click(within(radiogroup).getByRole('radio', { name: 'Conforme' }))
    await user.click(screen.getByRole('button', { name: 'Enviar inspección' }))

    await waitFor(() => expect(fakes.inspectionsSubmit).toHaveBeenCalledExactlyOnceWith({
      assignmentId: v1Assignment.id,
      answers: [{ result: 'conforme', observation: null }],
    }))
    expect(fakes.versionedWorkerSubmit).not.toHaveBeenCalled()
    expect(fakes.inspectionsOpen).toHaveBeenCalledExactlyOnceWith(v1Assignment.id)
  })

  it('routes opt-in administrator history list and detail through versioned clients with query preserved', async () => {
    const fakes = createServices({ versioned: true })
    const search = `?workerId=${workerId}&area=vehicles`
    fakes.versionedHistoryList.mockResolvedValue({
      ok: true,
      data: [versionedHistoryAttempt, legacyVersionedAttempt],
    })
    fakes.versionedHistoryRead.mockResolvedValue({
      ok: true,
      data: versionedHistoryAttempt,
    })
    renderRoutes(fakes.services, adminState, `/inspecciones${search}`)
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { name: 'Historial de inspecciones' }))
      .toBeInTheDocument()
    const articles = await screen.findAllByRole('article')
    expect(articles).toHaveLength(2)
    expect(fakes.versionedHistoryList).toHaveBeenCalledExactlyOnceWith({
      area: 'vehicles',
      workerId,
    })
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.historyRead).not.toHaveBeenCalled()
    expect(fakes.versionedWorkerListPending).not.toHaveBeenCalled()
    const versionedArticle = articles.find((article) =>
      within(article).queryByText('Inspección configurable (esquema 2)'))
    expect(versionedArticle).toBeDefined()
    const link = within(versionedArticle!).getByRole('link')
    expect(link).toHaveAttribute('href', `/inspecciones/${v2AttemptId}${search}`)

    await user.click(link)

    expect(await screen.findByRole('heading', { name: 'Bodega configurable' }))
      .toBeInTheDocument()
    expect(fakes.versionedHistoryRead).toHaveBeenCalledExactlyOnceWith(v2AttemptId)
    expect(fakes.historyRead).not.toHaveBeenCalled()
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(screen.getByRole('region', { name: 'Auditoría' })).toHaveTextContent('Aprobado')
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones${search}`,
    )
  })

  it('loads an opt-in direct detail by exact id with query and never reads the list', async () => {
    const fakes = createServices({ versioned: true })
    fakes.versionedHistoryRead.mockResolvedValue({
      ok: true,
      data: legacyVersionedAttempt,
    })
    renderRoutes(
      fakes.services,
      adminState,
      `/inspecciones/${v1AttemptId}?area=vehicles`,
    )

    const region = await screen.findByRole('region', { name: 'Detalle de inspección' })
    expect(await within(region).findByRole('heading', { name: 'Montacargas' }))
      .toBeInTheDocument()
    expect(within(region).getByText('Freno: No conforme')).toBeInTheDocument()
    expect(fakes.versionedHistoryRead).toHaveBeenCalledExactlyOnceWith(v1AttemptId)
    expect(fakes.versionedHistoryList).not.toHaveBeenCalled()
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.historyRead).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      '/inspecciones?area=vehicles',
    )
  })

  it('keeps the opt-in canonical detail redirect from a legacy attempt hash with query', async () => {
    const fakes = createServices({ versioned: true })
    fakes.versionedHistoryRead.mockResolvedValue({
      ok: true,
      data: versionedHistoryAttempt,
    })
    renderRoutes(
      fakes.services,
      adminState,
      `/inspecciones?workerId=${workerId}#inspection-attempt-${v2AttemptId}`,
    )

    expect(await screen.findByRole('heading', { name: 'Bodega configurable' }))
      .toBeInTheDocument()
    expect(fakes.versionedHistoryRead).toHaveBeenCalledExactlyOnceWith(v2AttemptId)
    expect(fakes.versionedHistoryList).not.toHaveBeenCalled()
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.historyRead).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${workerId}`,
    )
  })

  it('wires the opt-in administrator dashboard to versioned history without legacy reads', async () => {
    const fakes = createServices({ versioned: true })
    fakes.versionedHistoryList.mockResolvedValue({
      ok: true,
      data: [versionedHistoryAttempt, legacyVersionedAttempt],
    })
    renderRoutes(fakes.services, adminState, '/')

    const configurableSummary = await screen.findByRole('region', {
      name: 'Resumen de inspecciones configurables',
    })
    await waitFor(() => expect(fakes.versionedHistoryList).toHaveBeenCalledExactlyOnceWith({}))
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.versionedHistoryRead).not.toHaveBeenCalled()
    expect(fakes.versionedWorkerListPending).not.toHaveBeenCalled()
    expect(within(configurableSummary).getByText('Aprobadas', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
    const legacySummary = screen.getByRole('region', { name: 'Resumen del historial' })
    expect(within(legacySummary).getByText('Intentos', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
  })

  it('keeps the default administrator home on legacy history when versioned services are absent', async () => {
    const fakes = createServices()
    fakes.historyList.mockResolvedValue({ ok: true, data: [legacyHistoryAttempt] })
    renderRoutes(fakes.services, adminState, '/')

    const summary = await screen.findByRole('region', { name: 'Resumen del historial' })
    await waitFor(() => expect(fakes.historyList).toHaveBeenCalledExactlyOnceWith({}))
    expect(fakes.versionedHistoryList).not.toHaveBeenCalled()
    expect(within(summary).getByText('Intentos', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
  })

  it.each([
    ['list', '/inspecciones?area=vehicles'],
    ['detail', `/inspecciones/${v2AttemptId}?area=vehicles`],
  ])('blocks a worker from the opt-in administrator history %s route without history RPCs', async (_name, path) => {
    const fakes = createServices({ versioned: true })
    renderRoutes(fakes.services, workerState, path)

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    await waitFor(() => expect(fakes.versionedWorkerListPending).toHaveBeenCalledTimes(1))
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.historyRead).not.toHaveBeenCalled()
    expect(fakes.versionedHistoryList).not.toHaveBeenCalled()
    expect(fakes.versionedHistoryRead).not.toHaveBeenCalled()
  })

  it('blocks an administrator from the opt-in worker inbox without worker RPCs', async () => {
    const fakes = createServices({ versioned: true })
    renderRoutes(fakes.services, adminState, '/bandeja')

    expect(await screen.findByRole('region', { name: 'Resumen del historial' }))
      .toBeInTheDocument()
    await waitFor(() => expect(fakes.versionedHistoryList).toHaveBeenCalledExactlyOnceWith({}))
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(fakes.versionedWorkerListPending).not.toHaveBeenCalled()
    expect(fakes.versionedWorkerOpen).not.toHaveBeenCalled()
    expect(fakes.versionedWorkerSubmit).not.toHaveBeenCalled()
  })

  it('keeps explicit opt-in failures on versioned adapters without probing or falling back to v1', async () => {
    const admin = createServices({ versioned: true })
    admin.versionedHistoryList.mockResolvedValue({
      ok: false,
      reason: 'unsupported',
      message: 'missing rpc',
    })
    const adminView = renderRoutes(admin.services, adminState, '/inspecciones?area=vehicles')

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo cargar el historial.')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(admin.versionedHistoryList).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles' })
    expect(admin.historyList).not.toHaveBeenCalled()
    expect(admin.historyRead).not.toHaveBeenCalled()
    adminView.unmount()

    const worker = createServices({ versioned: true })
    worker.versionedWorkerListPending.mockResolvedValue({
      ok: false,
      reason: 'unsupported',
    })
    renderRoutes(worker.services, workerState, '/bandeja')

    expect(await screen.findByText('No pudimos cargar tus asignaciones. Inténtalo de nuevo.'))
      .toBeInTheDocument()
    expect(worker.versionedWorkerListPending).toHaveBeenCalledTimes(1)
    expect(worker.inspectionsListPending).not.toHaveBeenCalled()
    expect(worker.assignmentsListMine).not.toHaveBeenCalled()
    expect(worker.versionedWorkerOpen).not.toHaveBeenCalled()
    expect(worker.versionedWorkerSubmit).not.toHaveBeenCalled()
  })

  it('does not enable v2 publication or assignments in opt-in routes', async () => {
    const fakes = createServices({ versioned: true })
    const checklists = renderRoutes(fakes.services, adminState, '/checklists')

    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    await waitFor(() => expect(fakes.templatesList).toHaveBeenCalledTimes(1))
    expect(fakes.templatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesPublish).not.toHaveBeenCalled()
    checklists.unmount()

    renderRoutes(fakes.services, adminState, '/asignaciones')
    expect(await screen.findByRole('heading', { name: 'Asignar checklist' })).toBeInTheDocument()
    await waitFor(() => {
      expect(fakes.assignmentsListPublished).toHaveBeenCalledTimes(1)
      expect(fakes.assignmentsListWorkers).toHaveBeenCalledTimes(1)
    })
    expect(fakes.assignmentsCreate).not.toHaveBeenCalled()
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.versionedHistoryList).not.toHaveBeenCalled()
    expect(fakes.versionedWorkerListPending).not.toHaveBeenCalled()
  })

  it('keeps default administrator checklists and assignments on v1 with no versioned administration calls', async () => {
    const fakes = createServices()
    const checklists = renderRoutes(fakes.services, adminState, '/checklists')

    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    await waitFor(() => expect(fakes.templatesList).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('heading', { name: 'Plantillas versionadas' })).not.toBeInTheDocument()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesRead).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesPublish).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsCreate).not.toHaveBeenCalled()
    checklists.unmount()

    renderRoutes(fakes.services, adminState, '/asignaciones')
    expect(await screen.findByRole('heading', { name: 'Asignar checklist' })).toBeInTheDocument()
    await waitFor(() => {
      expect(fakes.assignmentsListPublished).toHaveBeenCalledTimes(1)
      expect(fakes.assignmentsListWorkers).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' }))
      .not.toBeInTheDocument()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesRead).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesPublish).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsCreate).not.toHaveBeenCalled()
    expect(fakes.assignmentsCreate).not.toHaveBeenCalled()
  })

  it('wires opt-in administrator checklists exclusively to versioned publication clients', async () => {
    const fakes = createServices({ versionedAdministration: true })
    fakes.versionedTemplatesList.mockResolvedValue({
      ok: true,
      data: [versionedDraftMetadata],
    })
    fakes.versionedTemplatesRead.mockResolvedValue({
      ok: true,
      data: versionedDraftVersion,
    })
    fakes.versionedTemplatesPublish.mockResolvedValue({
      ok: true,
      data: versionedPublishedVersion,
    })
    renderRoutes(fakes.services, adminState, '/checklists')
    const user = userEvent.setup({ delay: null })

    expect(await screen.findByRole('heading', { name: 'Plantillas versionadas' }))
      .toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Editar borrador' })).toBeEnabled()
    expect(fakes.versionedTemplatesList).toHaveBeenCalledExactlyOnceWith()
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.templatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesPublish).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesRead).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Editar borrador' }))
    expect(await screen.findByRole('form', { name: 'Borrador de checklist versionada' }))
      .toBeInTheDocument()
    expect(fakes.versionedTemplatesRead).toHaveBeenCalledExactlyOnceWith(versionedTemplateVersionId)
    await user.click(screen.getByRole('button', { name: 'Publicar versión' }))
    expect(await screen.findByText('Versión v2 publicada.')).toBeInTheDocument()
    expect(fakes.versionedTemplatesPublish).toHaveBeenCalledExactlyOnceWith(
      versionedTemplateId,
      versionedTemplateVersionId,
      versionedTemplateRevisionId,
    )
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.templatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesPublish).not.toHaveBeenCalled()
  })

  it('opens the dedicated versioned creation route from + Nueva plantilla on admin checklists', async () => {
    const fakes = createServices({ versionedAdministration: true })
    renderRoutes(fakes.services, adminState, '/checklists')
    const user = userEvent.setup({ delay: null })

    await screen.findByText('No hay versiones de checklist registradas.')
    const create = screen.getByRole('button', { name: '+ Nueva plantilla' })
    expect(create).toHaveTextContent('+ Nueva plantilla')
    expect(create).toBeEnabled()
    await user.click(create)

    expect(await screen.findByRole('heading', { name: 'Crear checklist' })).toBeInTheDocument()
    expect(await screen.findByRole('form', { name: 'Crear checklist' })).toBeInTheDocument()
    expect(screen.getByText('Nueva plantilla')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a checklists' })).toHaveAttribute('href', '/checklists')
    await waitFor(() => expect(fakes.versionedTemplatesList).toHaveBeenCalledTimes(2))
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
  })

  it('serves the dedicated versioned checklist creation route to administrators with the versioned client', async () => {
    const fakes = createServices({ versionedAdministration: true })
    fakes.versionedTemplatesSaveDraft.mockImplementation(async (input) => ({
      ok: true,
      data: {
        id: versionedTemplateVersionId,
        templateId: versionedTemplateId,
        version: 1,
        title: input.title,
        area: input.area,
        items: input.definition.questions.map((question) => question.prompt),
        publishedAt: null,
        draftRevision: versionedTemplateRevisionId,
        definition: input.definition,
      },
    }))
    renderRoutes(fakes.services, adminState, '/checklists/nueva')
    const user = userEvent.setup({ delay: null })

    const form = await screen.findByRole('form', { name: 'Crear checklist' })
    expect(screen.getByRole('heading', { level: 1, name: 'Crear checklist' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a checklists' })).toHaveAttribute('href', '/checklists')
    expect(await screen.findByRole('region', { name: 'Datos generales' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Respuestas predeterminadas' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Preguntas' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Auditoría' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Resumen del checklist' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Publicación' })).toBeInTheDocument()
    expect(fakes.versionedTemplatesList).toHaveBeenCalledExactlyOnceWith()
    expect(fakes.templatesList).not.toHaveBeenCalled()

    fireEvent.change(within(form).getByLabelText('Título'), { target: { value: 'Montacargas nueva' } })
    fireEvent.change(
      within(within(form).getByRole('group', { name: 'Pregunta 1' })).getByLabelText('Texto de la pregunta 1'),
      { target: { value: 'Extintor vigente' } },
    )
    await user.click(within(form).getByRole('button', { name: 'Guardar borrador' }))

    expect(await screen.findByText('Borrador guardado: v1.')).toBeInTheDocument()
    expect(fakes.versionedTemplatesSaveDraft).toHaveBeenCalledTimes(1)
    expect(fakes.versionedTemplatesSaveDraft.mock.calls[0][0]).toMatchObject({
      templateId: null,
      creationKey: expect.stringMatching(UUID_PATTERN),
      title: 'Montacargas nueva',
      area: 'vehicles',
    })
    expect(fakes.templatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesPublish).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesPublish).not.toHaveBeenCalled()
  })

  it('redirects /checklists/nueva to the existing checklists route when versioned administration is unavailable', async () => {
    const fakes = createServices()
    renderRoutes(fakes.services, adminState, '/checklists/nueva')

    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    await waitFor(() => expect(fakes.templatesList).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('heading', { name: 'Crear checklist' })).not.toBeInTheDocument()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesRead).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesPublish).not.toHaveBeenCalled()
  })

  it('redirects workers away from the dedicated versioned checklist creation route without admin calls', async () => {
    const fakes = createServices({ versionedAdministration: true })
    renderRoutes(fakes.services, workerState, '/checklists/nueva')

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    await waitFor(() => expect(fakes.inspectionsListPending).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('heading', { name: 'Crear checklist' })).not.toBeInTheDocument()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesRead).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesPublish).not.toHaveBeenCalled()
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.templatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesPublish).not.toHaveBeenCalled()
  })

  it('wires opt-in administrator assignments exclusively to versioned assignment clients', async () => {
    const fakes = createServices({ versionedAdministration: true })
    fakes.versionedAssignmentsListPublished.mockResolvedValue({
      ok: true,
      data: [versionedPublishedAssignment],
    })
    fakes.versionedAssignmentsListWorkers.mockResolvedValue({
      ok: true,
      data: [versionedAssignmentWorker],
    })
    fakes.versionedAssignmentsCreate.mockResolvedValue({
      ok: true,
      data: { id: versionedCreatedAssignmentId },
    })
    renderRoutes(fakes.services, adminState, '/asignaciones')
    const user = userEvent.setup({ delay: null })

    expect(await screen.findByRole('heading', { name: 'Asignar checklist versionada' }))
      .toBeInTheDocument()
    const versionOption = await screen.findByRole('radio', {
      name: /Montacargas configurable.*Vehículos.*v2/,
    })
    await waitFor(() => expect(versionOption).toBeEnabled())
    expect(fakes.versionedAssignmentsListPublished).toHaveBeenCalledExactlyOnceWith()
    expect(fakes.versionedAssignmentsListWorkers).toHaveBeenCalledExactlyOnceWith()
    expect(fakes.assignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.assignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.assignmentsCreate).not.toHaveBeenCalled()
    expect(fakes.templatesList).not.toHaveBeenCalled()

    await user.click(versionOption)
    await user.selectOptions(screen.getByRole('combobox', { name: /Trabajador/ }), workerId)
    fireEvent.change(screen.getByLabelText(/Fecha de vencimiento/), {
      target: { value: '2026-12-31' },
    })
    await user.click(screen.getByRole('button', { name: 'Asignar checklist versionada' }))

    await waitFor(() => expect(fakes.versionedAssignmentsCreate).toHaveBeenCalledTimes(1))
    expect(fakes.versionedAssignmentsCreate.mock.calls[0][0]).toEqual({
      versionId: versionedAssignmentVersionId,
      workerId,
      dueOn: '2026-12-31',
      creationKey: expect.stringMatching(UUID_PATTERN),
    })
    expect(await screen.findByText(new RegExp(`Identificador: ${versionedCreatedAssignmentId}`)))
      .toBeInTheDocument()
    expect(fakes.assignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.assignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.assignmentsCreate).not.toHaveBeenCalled()
  })

  it('surfaces versioned administration failures in the panels without falling back to v1', async () => {
    const templates = createServices({ versionedAdministration: true })
    templates.versionedTemplatesList.mockResolvedValue({ ok: false, reason: 'unsupported' })
    const checklists = renderRoutes(templates.services, adminState, '/checklists')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La administración de plantillas versionadas no está disponible en este proyecto.',
    )
    expect(templates.versionedTemplatesList).toHaveBeenCalledExactlyOnceWith()
    expect(templates.templatesList).not.toHaveBeenCalled()
    expect(templates.templatesSaveDraft).not.toHaveBeenCalled()
    expect(templates.templatesPublish).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'Plantillas' })).not.toBeInTheDocument()
    checklists.unmount()

    const assignments = createServices({ versionedAdministration: true })
    assignments.versionedAssignmentsListPublished.mockResolvedValue({
      ok: true,
      data: [versionedPublishedAssignment],
    })
    assignments.versionedAssignmentsListWorkers.mockResolvedValue({
      ok: true,
      data: [versionedAssignmentWorker],
    })
    assignments.versionedAssignmentsCreate.mockResolvedValue({
      ok: false,
      reason: 'invalid',
    })
    renderRoutes(assignments.services, adminState, '/asignaciones')
    const user = userEvent.setup({ delay: null })
    const versionOption = await screen.findByRole('radio', {
      name: /Montacargas configurable.*Vehículos.*v2/,
    })
    await waitFor(() => expect(versionOption).toBeEnabled())
    await user.click(versionOption)
    await user.selectOptions(screen.getByRole('combobox', { name: /Trabajador/ }), workerId)
    fireEvent.change(screen.getByLabelText(/Fecha de vencimiento/), {
      target: { value: '2026-12-31' },
    })
    await user.click(screen.getByRole('button', { name: 'Asignar checklist versionada' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El servidor rechazó los datos de la asignación. Revisa la versión, el trabajador y la fecha; no se creó ninguna asignación.',
    )
    expect(assignments.versionedAssignmentsCreate).toHaveBeenCalledTimes(1)
    expect(assignments.versionedAssignmentsCreate.mock.calls[0][0]).toEqual({
      versionId: versionedAssignmentVersionId,
      workerId,
      dueOn: '2026-12-31',
      creationKey: expect.stringMatching(UUID_PATTERN),
    })
    expect(assignments.assignmentsListPublished).not.toHaveBeenCalled()
    expect(assignments.assignmentsListWorkers).not.toHaveBeenCalled()
    expect(assignments.assignmentsCreate).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()
  })

  it('redirects workers away from opt-in administrator routes without admin calls', async () => {
    const fakes = createServices({ versionedAdministration: true })
    const checklists = renderRoutes(fakes.services, workerState, '/checklists')

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    await waitFor(() => expect(fakes.inspectionsListPending).toHaveBeenCalledTimes(1))
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.templatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.templatesPublish).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesRead).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesSaveDraft).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesPublish).not.toHaveBeenCalled()
    expect(fakes.assignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.assignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.assignmentsCreate).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsCreate).not.toHaveBeenCalled()
    checklists.unmount()

    renderRoutes(fakes.services, workerState, '/asignaciones')
    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.assignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListWorkers).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsCreate).not.toHaveBeenCalled()
  })

  it('keeps an opt-in administrator /bandeja redirect on the versioned dashboard metrics', async () => {
    const fakes = createServices({ versioned: true, versionedAdministration: true })
    fakes.versionedHistoryList.mockResolvedValue({
      ok: true,
      data: [versionedHistoryAttempt],
    })
    renderRoutes(fakes.services, adminState, '/bandeja')

    expect(await screen.findByRole('region', { name: 'Resumen de inspecciones configurables' }))
      .toBeInTheDocument()
    await waitFor(() => expect(fakes.versionedHistoryList).toHaveBeenCalledExactlyOnceWith({}))
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.versionedHistoryRead).not.toHaveBeenCalled()
    expect(fakes.versionedWorkerListPending).not.toHaveBeenCalled()
    expect(fakes.versionedTemplatesList).not.toHaveBeenCalled()
    expect(fakes.versionedAssignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.assignmentsListMine).not.toHaveBeenCalled()
    const summary = screen.getByRole('region', { name: 'Resumen de inspecciones configurables' })
    expect(within(summary).getByText('Inspecciones configurables', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
    expect(within(summary).getByText('Aprobadas', { selector: 'dt' }).nextElementSibling)
      .toHaveTextContent(/^1$/)
  })

  it('remounts the opt-in worker inbox when the authenticated user identity changes', async () => {
    const fakes = createServices({ versioned: true })
    fakes.versionedWorkerListPending.mockResolvedValue({ ok: true, data: [v1Assignment] })
    fakes.versionedWorkerOpen.mockResolvedValue({ ok: true, data: openedV1 })
    const view = renderRoutes(fakes.services, workerState, '/bandeja')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Montacargas' }))
      .toBeInTheDocument()

    view.rerender(tree(fakes.services, { ...workerState, userId: 'worker-2' }, '/bandeja'))

    expect(await screen.findByRole('button', { name: 'Abrir Montacargas' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: 'Montacargas' }))
      .not.toBeInTheDocument()
    expect(fakes.versionedWorkerListPending).toHaveBeenCalledTimes(2)
    expect(fakes.versionedWorkerOpen).toHaveBeenCalledTimes(1)
  })
})
