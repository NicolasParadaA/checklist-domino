import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { VersionedAssignmentsClient } from '../features/assignments'
import { SIGN_IN_ERROR_INVALID_CREDENTIALS, type SignOutResult } from '../features/auth'
import type {
  InspectionsClient,
  VersionedInspectionHistoryAttemptV1,
  VersionedInspectionHistoryClient,
  VersionedInspectionHistoryDetailClient,
  VersionedInspectionHistoryDetailResult,
  VersionedInspectionHistoryResult,
  VersionedInspectionsClient,
  VersionedPendingAssignment,
} from '../features/inspections'
import type { VersionedTemplatesClient } from '../features/templates'
import type { SupabaseConfigResult } from '../shared/config/supabaseConfig'
import { createFakeAuthClient, type FakeAuthClient } from '../test/fakeAuthClient'
import { AuthApp } from './AuthApp'
import type { AppServices } from './services/appServices'

const createAppServicesMock = vi.hoisted(() => vi.fn())
vi.mock('./services/appServices', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/appServices')>()
  return {
    ...actual,
    createAppServices: createAppServicesMock,
  }
})

const configured: SupabaseConfigResult = {
  status: 'configured',
  config: {
    url: 'https://demo-project.supabase.co',
    publishableKey: 'sb_publishable_demo',
  },
}

const workerId = '44444444-4444-4444-8444-444444444444'
const assignmentId = '99999999-9999-4999-8999-999999999999'
const attemptId = '11111111-1111-4111-8111-111111111111'
const templateVersionId = '22222222-2222-4222-8222-222222222222'
const secondAssignmentId = '33333333-3333-4333-8333-333333333333'

const historyAttempt: VersionedInspectionHistoryAttemptV1 = {
  workerId,
  assignmentId,
  attemptId,
  attemptNo: 1,
  templateVersionId,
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
  answerSchema: 1,
  auditResult: null,
}

const workerPendingRow: VersionedPendingAssignment = {
  id: assignmentId,
  title: 'Montacargas',
  area: 'vehicles',
  version: 2,
  dueOn: '2026-12-12',
  answerSchema: 1,
}

// Extreme fixed past date keeps the Vencida assertion independent of the wall clock.
const overdueWorkerRow: VersionedPendingAssignment = {
  ...workerPendingRow,
  dueOn: '0001-01-01',
}

const secondWorkerRow: VersionedPendingAssignment = {
  id: secondAssignmentId,
  title: 'Bodega',
  area: 'premises',
  version: 1,
  dueOn: '2026-12-13',
  answerSchema: 2,
}

function createServices(auth: FakeAuthClient = createFakeAuthClient()) {
  const inspectionsOpen = vi.fn<InspectionsClient['open']>(
    async () => ({ ok: false, reason: 'stale' }),
  )
  const inspectionsSubmit = vi.fn<InspectionsClient['submit']>(
    async () => ({ ok: false, reason: 'unconfirmed' }),
  )
  const workerListPending = vi.fn<VersionedInspectionsClient['listPending']>(
    async () => ({ ok: true, data: [] }),
  )
  const workerOpen = vi.fn<VersionedInspectionsClient['open']>(
    async () => ({ ok: false, reason: 'stale' }),
  )
  const workerSubmit = vi.fn<VersionedInspectionsClient['submit']>(
    async () => ({ ok: false, reason: 'unconfirmed' }),
  )
  const historyList = vi.fn<VersionedInspectionHistoryClient['list']>(
    async () => ({ ok: true, data: [] }),
  )
  const historyRead = vi.fn<VersionedInspectionHistoryDetailClient['read']>(
    async () => ({ ok: false, reason: 'missing' }),
  )
  const templatesList = vi.fn<VersionedTemplatesClient['list']>(
    async () => ({ ok: true, data: [] }),
  )
  const templatesListLifecycle = vi.fn<VersionedTemplatesClient['listLifecycle']>(
    async () => ({ ok: true, data: [] }),
  )
  const templatesRead = vi.fn<VersionedTemplatesClient['read']>()
  const templatesSaveDraft = vi.fn<VersionedTemplatesClient['saveDraft']>()
  const templatesPublish = vi.fn<VersionedTemplatesClient['publish']>()
  const templatesArchive = vi.fn<VersionedTemplatesClient['archive']>()
  const templatesDeleteDraft = vi.fn<VersionedTemplatesClient['deleteDraft']>()
  const assignmentsListPublished = vi.fn<VersionedAssignmentsClient['listPublished']>(
    async () => ({ ok: true, data: [] }),
  )
  const assignmentsListWorkers = vi.fn<VersionedAssignmentsClient['listWorkers']>(
    async () => ({ ok: true, data: [] }),
  )
  const assignmentsCreate = vi.fn<VersionedAssignmentsClient['create']>()
  const services: AppServices = {
    auth,
    inspections: {
      open: inspectionsOpen,
      submit: inspectionsSubmit,
    },
    versionedInspections: {
      worker: {
        listPending: workerListPending,
        open: workerOpen,
        submit: workerSubmit,
      },
      history: {
        list: historyList,
        read: historyRead,
      },
    },
    versionedAdministration: {
      templates: {
        list: templatesList,
        listLifecycle: templatesListLifecycle,
        read: templatesRead,
        saveDraft: templatesSaveDraft,
        publish: templatesPublish,
        archive: templatesArchive,
        deleteDraft: templatesDeleteDraft,
      },
      assignments: {
        listPublished: assignmentsListPublished,
        listWorkers: assignmentsListWorkers,
        create: assignmentsCreate,
      },
    },
  }
  return {
    auth,
    services,
    inspectionsOpen,
    inspectionsSubmit,
    workerListPending,
    workerOpen,
    workerSubmit,
    historyList,
    historyRead,
    templatesList,
    templatesListLifecycle,
    templatesRead,
    templatesSaveDraft,
    templatesPublish,
    templatesArchive,
    templatesDeleteDraft,
    assignmentsListPublished,
    assignmentsListWorkers,
    assignmentsCreate,
  }
}

function renderApp(
  configResult: SupabaseConfigResult,
  services: AppServices,
  path = '/',
) {
  const createServicesProp = vi.fn(() => services)
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthApp configResult={configResult} createServices={createServicesProp} />
    </MemoryRouter>,
  )
  return { createServices: createServicesProp }
}

function expectSectionLink(name: string, href: string) {
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
}

async function submitCredentials(email: string, password: string) {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Correo'), email)
  await user.type(screen.getByLabelText('Contraseña'), password)
  await user.click(screen.getByRole('button', { name: 'Ingresar' }))
  return user
}

describe('AuthApp configuration boundary', () => {
  it('reports a missing URL without initializing the Supabase client', () => {
    const fakes = createServices()
    const { createServices: createServicesProp } = renderApp(
      { status: 'unconfigured', problem: 'missing-url' },
      fakes.services,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('VITE_SUPABASE_URL')
    expect(screen.queryByRole('button', { name: 'Ingresar' })).not.toBeInTheDocument()
    expect(createServicesProp).not.toHaveBeenCalled()
  })

  it('reports an invalid publishable key without initializing the Supabase client', () => {
    const fakes = createServices()
    const { createServices: createServicesProp } = renderApp(
      { status: 'unconfigured', problem: 'invalid-publishable-key' },
      fakes.services,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('sb_publishable_')
    expect(screen.queryByLabelText('Correo')).not.toBeInTheDocument()
    expect(createServicesProp).not.toHaveBeenCalled()
  })

  it('initializes the app services once from the validated configuration', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const fakes = createServices(fake)
    const { createServices: createServicesProp } = renderApp(configured, fakes.services)

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(createServicesProp).toHaveBeenCalledExactlyOnceWith(configured.config)
  })

  it('uses the single composition factory by default for the validated configuration', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const fakes = createServices(fake)
    createAppServicesMock.mockReturnValueOnce(fakes.services)
    render(
      <MemoryRouter>
        <AuthApp configResult={configured} />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(createAppServicesMock).toHaveBeenCalledExactlyOnceWith(configured.config)
  })
})

describe('AuthApp sign-in and role view', () => {
  it('presents a named sign-in form with the original credential semantics', async () => {
    const fakes = createServices()
    renderApp(configured, fakes.services)

    const form = within(await screen.findByRole('form', { name: 'Iniciar sesión' }))
    expect(form.getByLabelText('Correo')).toHaveAttribute('type', 'email')
    expect(form.getByLabelText('Correo')).toHaveAttribute('autocomplete', 'username')
    expect(form.getByLabelText('Contraseña')).toHaveAttribute('type', 'password')
    expect(form.getByLabelText('Contraseña')).toHaveAttribute('autocomplete', 'current-password')
    expect(form.getByRole('button', { name: 'Ingresar' })).toHaveAttribute('type', 'submit')
    expect(screen.queryByRole('navigation', { name: 'Navegación principal' })).not.toBeInTheDocument()
  })

  it('never displays an administrator history response after switching to a worker', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const fakes = createServices(fake)
    let finish!: (result: VersionedInspectionHistoryResult) => void
    fakes.historyList.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    renderApp(configured, fakes.services, '/inspecciones')
    const heading = { name: 'Historial de inspecciones' }
    const history = await screen.findByRole('heading', heading)
    const historyRegion = screen.getByRole('region', { name: 'Historial administrativo' })
    expect(historyRegion).toContainElement(history)
    expectSectionLink('Historial de inspecciones', '/inspecciones')
    await waitFor(() => expect(fakes.historyList).toHaveBeenCalledExactlyOnceWith({}))
    act(() => fake.emitSession({ id: 'user-b' }))
    await screen.findByText('Rol asignado: Trabajador')
    await screen.findByRole('heading', { name: 'Mi bandeja' })
    await act(async () => {
      finish({ ok: true, data: [{ ...historyAttempt, title: 'Registro tardío' }] })
    })
    expect(screen.queryByRole('heading', heading)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: heading.name })).not.toBeInTheDocument()
    expect(screen.queryByText(/Registro tardío/)).not.toBeInTheDocument()
    expect(fakes.historyList).toHaveBeenCalledTimes(1)
    expect(fakes.historyRead).not.toHaveBeenCalled()
  })

  it('mounts the versioned template library only for the confirmed administrator, not the next worker session', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services, '/checklists')
    expect(await screen.findByRole('heading', { name: 'Plantillas versionadas' })).toBeInTheDocument()
    expect(await screen.findByText('No hay versiones de checklist registradas.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' })).not.toBeInTheDocument()

    act(() => fake.emitSession({ id: 'user-b' }))
    expect(await screen.findByText('Rol asignado: Trabajador')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Plantillas versionadas' })).not.toBeInTheDocument()
    expect(fakes.templatesListLifecycle).toHaveBeenCalledTimes(1)
    expect(fakes.templatesList).not.toHaveBeenCalled()
  })

  it('shows the Administrador role only after the own profile resolves', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await submitCredentials('admin@example.test', 'secret')

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(fake.calls.signIn).toEqual([{ email: 'admin@example.test', password: 'secret' }])
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument()
  })

  it('shows the Trabajador role for a worker profile', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
      onSignIn: (client) => client.emitSession({ id: 'user-b' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await submitCredentials('worker@example.test', 'secret')

    expect(await screen.findByText(/Trabajador/)).toBeInTheDocument()
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
  })

  it('restores an existing session without showing the sign-in form', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ingresar' })).not.toBeInTheDocument()
  })

  it('shows a stable message when credentials are rejected', async () => {
    const fake = createFakeAuthClient({
      signInResult: { ok: false, message: SIGN_IN_ERROR_INVALID_CREDENTIALS },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await submitCredentials('admin@example.test', 'wrong')

    expect(await screen.findByRole('alert')).toHaveTextContent(SIGN_IN_ERROR_INVALID_CREDENTIALS)
    expect(screen.getByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
    expect(fake.calls.signIn).toHaveLength(1)
  })
})

describe('AuthApp section routes', () => {
  it('renders one administrator section per route and renders only the active panel', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await screen.findByRole('region', { name: 'Resumen del historial' })
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Plantillas versionadas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' })).not.toBeInTheDocument()
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.templatesListLifecycle).not.toHaveBeenCalled()
    expect(fakes.assignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.historyList).toHaveBeenCalledExactlyOnceWith({})

    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: 'Checklists' }))
    expect(await screen.findByRole('heading', { name: 'Plantillas versionadas' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(fakes.templatesListLifecycle).toHaveBeenCalledTimes(1)
    expect(fakes.templatesList).not.toHaveBeenCalled()

    await user.click(screen.getByRole('link', { name: 'Asignaciones' }))
    expect(await screen.findByRole('heading', { name: 'Asignar checklist versionada' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Asignaciones' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Plantillas versionadas' })).not.toBeInTheDocument()
    expect(fakes.assignmentsListPublished).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('link', { name: 'Historial de inspecciones' }))
    expect(await screen.findByRole('heading', { name: 'Historial de inspecciones' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Historial de inspecciones' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' })).not.toBeInTheDocument()
    expect(fakes.historyList).toHaveBeenCalledTimes(2)
  })

  it('preserves an administrator deep link through sign-in', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services, '/checklists')
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()

    await submitCredentials('admin@example.test', 'secret')
    expect(await screen.findByRole('heading', { name: 'Plantillas versionadas' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
  })

  it('redirects a worker from an administrator route without reading its data', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-b' },
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services, '/inspecciones')

    const inboxHeading = await screen.findByRole('heading', { name: 'Mi bandeja' })
    expect(screen.getByRole('link', { name: 'Mi bandeja' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Inicio' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Historial de inspecciones' })).not.toBeInTheDocument()
    expect(fakes.historyList).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(fakes.workerListPending).toHaveBeenCalledTimes(1)
    })

    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: 'Mi bandeja' }))
    expect(screen.getByRole('heading', { name: 'Mi bandeja' })).toBe(inboxHeading)
    expect(fakes.workerListPending).toHaveBeenCalledTimes(1)
  })

  it('redirects an administrator from the worker inbox to the inspection home', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services, '/bandeja')

    expect(await screen.findByRole('region', { name: 'Resumen del historial' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(fakes.workerListPending).not.toHaveBeenCalled()
    expect(fakes.historyList).toHaveBeenCalledExactlyOnceWith({})
  })
})

describe('AuthApp fail-closed role handling', () => {
  it('denies access when the own profile row is missing', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'missing' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await submitCredentials('admin@example.test', 'secret')

    expect(await screen.findByText(/no tiene un perfil autorizado/)).toBeInTheDocument()
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Trabajador/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })

  it('denies access when the profile role is outside the contract', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'invalid-role' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await submitCredentials('admin@example.test', 'secret')

    expect(await screen.findByText(/rol no permitido/)).toBeInTheDocument()
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })

  it('denies access when the profile query fails', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'error' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await submitCredentials('admin@example.test', 'secret')

    expect(await screen.findByText(/No pudimos verificar tu rol/)).toBeInTheDocument()
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
  })
})

describe('AuthApp session lifecycle', () => {
  it('keeps an in-flight sign-out locked and displays its result when the same user resolves a role', async () => {
    const fake = createFakeAuthClient({ initialSessionUser: { id: 'user-a' }, manualProfiles: true })
    let finishSignOut!: (result: SignOutResult) => void
    const pendingSignOut = new Promise<SignOutResult>((resolve) => { finishSignOut = resolve })
    fake.signOut = vi.fn(() => pendingSignOut)
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)
    const user = userEvent.setup()
    const signOut = () => screen.getByRole('button', { name: 'Cerrar sesión' })

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(signOut()).toBeDisabled()
    await act(() => fake.completeProfileRequest(0, { status: 'resolved', role: 'admin' }))
    expect(screen.getByRole('heading', { name: 'Hola, equipo' })).toBeInTheDocument()
    expect(signOut()).toBeDisabled()
    expect(fake.signOut).toHaveBeenCalledTimes(1)

    await act(() => finishSignOut({ ok: false }))
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cerrar sesión. Inténtalo de nuevo.')
    expect(signOut()).toBeEnabled()
  })

  it('isolates administrator routes, closes the mobile menu, and removes panels on sign-out', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
      onSignOut: (client) => client.emitSession(null),
      onSignIn: (client) => client.emitSession({ id: 'user-b' }),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services, '/checklists')

    const templatesHeading = await screen.findByRole('heading', { name: 'Plantillas versionadas' })
    const templatesRegion = screen.getByRole('region', { name: 'Biblioteca de checklists' })
    expect(templatesRegion).toContainElement(templatesHeading)
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Historial administrativo' })).not.toBeInTheDocument()
    expect(fakes.assignmentsListPublished).not.toHaveBeenCalled()
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
    const greeting = screen.getByRole('heading', { name: 'Hola, equipo' })
    const header = greeting.closest('header')
    expect(header).toContainElement(screen.getByText('Tu prevención, simple y bajo control.'))
    expect(header).toContainElement(screen.getByRole('button', { name: 'Menú PREVEO' }))
    expect(header).toContainElement(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expectSectionLink('Inicio', '/')
    expectSectionLink('Checklists', '/checklists')
    expectSectionLink('Asignaciones', '/asignaciones')
    expectSectionLink('Historial de inspecciones', '/inspecciones')
    expectSectionLink('Crear asignación', '/asignaciones')
    expect(await screen.findByText('No hay versiones de checklist registradas.')).toBeInTheDocument()

    const user = userEvent.setup()
    const menu = screen.getByRole('button', { name: 'Menú PREVEO' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await user.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('link', { name: 'Asignaciones' }))
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    const assignmentsHeading = await screen.findByRole('heading', { name: 'Asignar checklist versionada' })
    const assignmentsRegion = screen.getByRole('region', { name: 'Asignaciones de checklists' })
    expect(assignmentsRegion).toContainElement(assignmentsHeading)
    expect(screen.queryByRole('heading', { name: 'Plantillas versionadas' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Asignaciones' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Crear asignación' })).not.toBeInTheDocument()
    expect(fakes.assignmentsListPublished).toHaveBeenCalledTimes(1)
    expect(fakes.assignmentsListWorkers).toHaveBeenCalledTimes(1)
    expect(fakes.historyList).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Navegación principal' })).not.toBeInTheDocument()
    expect(templatesHeading).not.toBeInTheDocument()
    expect(assignmentsHeading).not.toBeInTheDocument()
    expect(fake.calls.signOut).toBe(1)

    await submitCredentials('worker@example.test', 'secret')
    const inboxHeading = await screen.findByRole('heading', { name: 'Mi bandeja' })
    const inboxRegion = screen.getByRole('region', { name: 'Bandeja del trabajador' })
    expect(inboxRegion).toContainElement(inboxHeading)
    expect(screen.queryByRole('link', { name: 'Inicio' })).not.toBeInTheDocument()
    expectSectionLink('Mi bandeja', '/bandeja')
    expect(screen.queryByRole('link', { name: 'Asignaciones' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Checklists' })).not.toBeInTheDocument()
    expect(screen.getByText('Rol asignado: Trabajador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Plantillas versionadas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' })).not.toBeInTheDocument()
    expect(fakes.templatesListLifecycle).toHaveBeenCalledTimes(1)
    expect(fakes.templatesList).not.toHaveBeenCalled()
    expect(fakes.assignmentsListPublished).toHaveBeenCalledTimes(1)
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.workerListPending).toHaveBeenCalledTimes(1)
  })

  it('signs out and returns to the sign-in form', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
      onSignOut: (client) => client.emitSession(null),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))

    expect(await screen.findByRole('button', { name: 'Ingresar' })).toBeInTheDocument()
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
    expect(fake.calls.signOut).toBe(1)
  })

  it('does not reuse the previous role when another user signs in', async () => {
    const fake = createFakeAuthClient({
      manualProfiles: true,
      initialSessionUser: { id: 'user-a' },
      onSignOut: (client) => client.emitSession(null),
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    expect(await screen.findByText(/Verificando rol/)).toBeInTheDocument()
    await act(async () => {
      fake.completeProfileRequest(0, { status: 'resolved', role: 'admin' })
    })
    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(await screen.findByRole('button', { name: 'Ingresar' })).toBeInTheDocument()

    await act(async () => {
      fake.emitSession({ id: 'user-b' })
    })
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
    expect(screen.getByText(/Verificando rol/)).toBeInTheDocument()

    await act(async () => {
      fake.completeProfileRequest(1, { status: 'resolved', role: 'worker' })
    })
    expect(await screen.findByText(/Trabajador/)).toBeInTheDocument()
  })

  it('ignores a late profile resolution from the previous user', async () => {
    const fake = createFakeAuthClient({ manualProfiles: true })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services)

    await act(async () => {
      fake.emitSession({ id: 'user-a' })
    })
    expect(fake.pendingProfileRequests()).toEqual(['user-a'])

    await act(async () => {
      fake.emitSession({ id: 'user-b' })
    })
    expect(fake.pendingProfileRequests()).toEqual(['user-a', 'user-b'])
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()

    await act(async () => {
      fake.completeProfileRequest(0, { status: 'resolved', role: 'admin' })
    })
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
    expect(screen.getByText(/Verificando rol/)).toBeInTheDocument()

    await act(async () => {
      fake.completeProfileRequest(1, { status: 'resolved', role: 'worker' })
    })
    expect(await screen.findByText(/Trabajador/)).toBeInTheDocument()
  })
})

describe('AuthApp administrator assignment panel', () => {
  it('mounts the versioned assignment panel only for the confirmed administrator, not the next worker session', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const fakes = createServices(fake)
    renderApp(configured, fakes.services, '/asignaciones')
    expect(await screen.findByRole('heading', { name: 'Asignar checklist versionada' })).toBeInTheDocument()
    expect(await screen.findByText('No hay versiones publicadas versionadas todavía.')).toBeInTheDocument()

    act(() => fake.emitSession({ id: 'user-b' }))
    expect(await screen.findByText('Rol asignado: Trabajador')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist versionada' })).not.toBeInTheDocument()
    expect(fakes.assignmentsListPublished).toHaveBeenCalledTimes(1)
    expect(fakes.assignmentsListWorkers).toHaveBeenCalledTimes(1)
    expect(fakes.assignmentsCreate).not.toHaveBeenCalled()
  })
})

describe('AuthApp worker assignment inbox', () => {
  it('never mounts the inbox or reads assignments for the administrator', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const fakes = createServices(fake)
    fakes.workerListPending.mockResolvedValue({ ok: true, data: [workerPendingRow] })
    renderApp(configured, fakes.services)

    expect(await screen.findByText('Rol asignado: Administrador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(fakes.workerListPending).not.toHaveBeenCalled()
  })

  it('keeps no assignment from the previous worker while the next role resolves', async () => {
    const fake = createFakeAuthClient({ manualProfiles: true, initialSessionUser: { id: 'user-a' } })
    const fakes = createServices(fake)
    fakes.workerListPending
      .mockResolvedValueOnce({ ok: true, data: [workerPendingRow] })
      .mockResolvedValueOnce({ ok: true, data: [secondWorkerRow] })
    renderApp(configured, fakes.services)

    await act(async () => {
      fake.completeProfileRequest(0, { status: 'resolved', role: 'worker' })
    })
    expect(await screen.findByText('Montacargas')).toBeInTheDocument()

    await act(async () => {
      fake.emitSession({ id: 'user-b' })
    })
    expect(screen.getByText(/Verificando rol/)).toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()

    await act(async () => {
      fake.completeProfileRequest(1, { status: 'resolved', role: 'worker' })
    })
    expect(await screen.findByText('Bodega')).toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(fakes.workerListPending).toHaveBeenCalledTimes(2)
  })

  it('shows the verified worker the pending inbox with its Vencida chip and keeps it from the administrator', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const fakes = createServices(fake)
    fakes.workerListPending.mockResolvedValue({ ok: true, data: [overdueWorkerRow] })
    renderApp(configured, fakes.services)

    expect(await screen.findByText('Rol asignado: Administrador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(fakes.workerListPending).not.toHaveBeenCalled()

    act(() => fake.emitSession({ id: 'user-b' }))
    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    const inbox = within(screen.getByRole('region', { name: 'Bandeja del trabajador' }))
    const row = (await inbox.findAllByRole('listitem'))[0]
    expect(row).toHaveTextContent('Vehículos · v2 · Vence el 0001-01-01')
    expect(within(row).getByText('Vencida')).toBeInTheDocument()
    expect(fakes.workerListPending).toHaveBeenCalledTimes(1)

    await userEvent.setup().click(screen.getByRole('button', { name: 'Abrir Montacargas' }))
    // The V2 client opens every row, including schema 1; schema-1 submit/read-back uses the legacy transport.
    await waitFor(() => expect(fakes.workerOpen).toHaveBeenCalledWith(overdueWorkerRow.id))
  })

  it('never shows the previous worker pending response to the next worker', async () => {
    const finishes: Array<(result: Awaited<ReturnType<VersionedInspectionsClient['listPending']>>) => void> = []
    const fake = createFakeAuthClient({ manualProfiles: true })
    const fakes = createServices(fake)
    fakes.workerListPending.mockImplementation(
      () => new Promise((resolve) => { finishes.push(resolve) }),
    )
    renderApp(configured, fakes.services)

    await act(async () => { fake.emitSession({ id: 'user-a' }) })
    await act(async () => { fake.completeProfileRequest(0, { status: 'resolved', role: 'worker' }) })
    expect(fakes.workerListPending).toHaveBeenCalledTimes(1)
    await act(async () => { fake.emitSession({ id: 'user-b' }) })
    await act(async () => { fake.completeProfileRequest(1, { status: 'resolved', role: 'worker' }) })
    expect(fakes.workerListPending).toHaveBeenCalledTimes(2)

    finishes[1]({ ok: true, data: [secondWorkerRow] })
    expect(await screen.findByText('Bodega')).toBeInTheDocument()
    finishes[0]({ ok: true, data: [workerPendingRow] })
    await Promise.resolve()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(screen.getByText('Bodega')).toBeInTheDocument()
  })

  it('surfaces a versioned inbox read failure for the verified worker without stale rows', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
      onSignIn: (client) => client.emitSession({ id: 'user-b' }),
    })
    const fakes = createServices(fake)
    fakes.workerListPending.mockResolvedValue({ ok: false, reason: 'unsupported' })
    renderApp(configured, fakes.services)

    await submitCredentials('worker@example.test', 'secret')

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    expect(await screen.findByText('No pudimos cargar tus asignaciones. Inténtalo de nuevo.'))
      .toBeInTheDocument()
    expect(fakes.workerListPending).toHaveBeenCalledTimes(1)
    const inbox = within(screen.getByRole('region', { name: 'Bandeja del trabajador' }))
    expect(inbox.queryByRole('listitem')).not.toBeInTheDocument()
    expect(inbox.queryByRole('button', { name: /^Abrir / })).not.toBeInTheDocument()
  })
})

describe('AuthApp inspection history detail routes', () => {
  const adminAuth = () => createFakeAuthClient({
    initialSessionUser: { id: 'user-a' },
    profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
  })

  it('opens the canonical detail from a summary article and keeps list search on navigation and back', async () => {
    const fake = adminAuth()
    const fakes = createServices(fake)
    fakes.historyList.mockResolvedValue({ ok: true, data: [historyAttempt] })
    fakes.historyRead.mockResolvedValue({ ok: true, data: historyAttempt })
    const search = `?workerId=${historyAttempt.workerId}&area=vehicles`
    renderApp(configured, fakes.services, `/inspecciones${search}`)

    const article = await screen.findByRole('article')
    expect(within(article).queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    const link = within(article).getByRole('link')
    expect(link).toHaveAttribute('href', `/inspecciones/${historyAttempt.attemptId}${search}`)

    const user = userEvent.setup()
    await user.click(link)

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(fakes.historyRead).toHaveBeenCalledExactlyOnceWith(historyAttempt.attemptId)
    expect(fakes.historyList).toHaveBeenCalledExactlyOnceWith({
      area: 'vehicles',
      workerId: historyAttempt.workerId,
    })
    expect(screen.getByText('Ajustar freno')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones${search}`,
    )
  })

  it('loads an administrator direct detail entry by exact id without reading the list', async () => {
    const fake = adminAuth()
    const fakes = createServices(fake)
    fakes.historyRead.mockResolvedValue({ ok: true, data: historyAttempt })
    renderApp(
      configured,
      fakes.services,
      `/inspecciones/${historyAttempt.attemptId}?area=vehicles`,
    )

    const detailRegion = await screen.findByRole('region', { name: 'Detalle de inspección' })
    expect(await within(detailRegion).findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(within(detailRegion).getByText('Freno: No conforme')).toBeInTheDocument()
    expect(within(detailRegion).getByText('Ajustar freno')).toBeInTheDocument()
    expect(fakes.historyRead).toHaveBeenCalledExactlyOnceWith(historyAttempt.attemptId)
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      '/inspecciones?area=vehicles',
    )
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  it('redirects an old attempt hash on the history route to its canonical detail with search preserved', async () => {
    const fake = adminAuth()
    const fakes = createServices(fake)
    fakes.historyRead.mockResolvedValue({ ok: true, data: historyAttempt })
    renderApp(
      configured,
      fakes.services,
      `/inspecciones?workerId=${historyAttempt.workerId}#inspection-attempt-${historyAttempt.attemptId}`,
    )

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(fakes.historyRead).toHaveBeenCalledExactlyOnceWith(historyAttempt.attemptId)
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${historyAttempt.workerId}`,
    )
  })

  it('redirects a worker away from the detail route without reading history or detail', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-b' },
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
    })
    const fakes = createServices(fake)
    renderApp(
      configured,
      fakes.services,
      `/inspecciones/${historyAttempt.attemptId}`,
    )

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Detalle de inspección' })).not.toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(fakes.historyList).not.toHaveBeenCalled()
    expect(fakes.historyRead).not.toHaveBeenCalled()
    await waitFor(() => expect(fakes.workerListPending).toHaveBeenCalledTimes(1))
  })

  it('hides a missing versioned detail attempt without reading the list', async () => {
    const fake = adminAuth()
    const fakes = createServices(fake)
    fakes.historyRead.mockResolvedValue({ ok: false, reason: 'missing' })
    renderApp(configured, fakes.services, `/inspecciones/${historyAttempt.attemptId}`)

    expect(await screen.findByText('No se pudo mostrar la inspección.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(fakes.historyRead).toHaveBeenCalledExactlyOnceWith(historyAttempt.attemptId)
    expect(fakes.historyList).not.toHaveBeenCalled()
  })

  it('never shows a previous administrator session detail result to the next session', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'admin' },
      },
    })
    const fakes = createServices(fake)
    const pending: Array<{
      resolve: (result: VersionedInspectionHistoryDetailResult) => void
    }> = []
    fakes.historyRead.mockImplementation(
      () => new Promise((resolve) => { pending.push({ resolve }) }),
    )
    renderApp(
      configured,
      fakes.services,
      `/inspecciones/${historyAttempt.attemptId}`,
    )
    await waitFor(() => expect(fakes.historyRead).toHaveBeenCalledTimes(1))

    act(() => fake.emitSession({ id: 'user-b' }))
    await waitFor(() => expect(fakes.historyRead).toHaveBeenCalledTimes(2))
    expect(pending).toHaveLength(2)

    await act(async () => pending[1].resolve({
      ok: true, data: { ...historyAttempt, title: 'Bodega' },
    }))
    expect(await screen.findByRole('heading', { name: 'Bodega' })).toBeInTheDocument()

    await act(async () => pending[0].resolve({
      ok: true, data: historyAttempt,
    }))
    expect(screen.getByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(fakes.historyList).not.toHaveBeenCalled()
  })
})
