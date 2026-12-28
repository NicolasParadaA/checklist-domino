import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type {
  InspectionHistoryAttempt,
  InspectionHistoryClient,
  InspectionHistoryDetailClient,
  InspectionHistoryResult,
  InspectionsClient,
} from '../features/inspections'
import type { SupabaseConfigResult } from '../shared/config/supabaseConfig'
import { createFakeAuthClient, type FakeAuthClient } from '../test/fakeAuthClient'
import { AuthApp } from './AuthApp'
import { SIGN_IN_ERROR_INVALID_CREDENTIALS, type SignOutResult } from '../features/auth'
import type { AppServices } from './services/appServices'

const createDeployedAppServicesMock = vi.hoisted(() => vi.fn())
vi.mock('./services/appServices', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/appServices')>()
  return {
    ...actual,
    createDeployedAppServices: createDeployedAppServicesMock,
  }
})

const configured: SupabaseConfigResult = {
  status: 'configured',
  config: {
    url: 'https://demo-project.supabase.co',
    publishableKey: 'sb_publishable_demo',
  },
}

type TestServices = {
  auth?: FakeAuthClient
  templates?: AppServices['templates']
  assignments?: Partial<NonNullable<AppServices['assignments']>>
  inspections?: Partial<NonNullable<AppServices['inspections']>>
  inspectionHistory?: AppServices['inspectionHistory']
}

function renderApp(
  configResult: SupabaseConfigResult,
  input: TestServices | FakeAuthClient = {},
  path = '/',
) {
  const servicesInput: TestServices = 'signIn' in input ? { auth: input } : input
  const fake = servicesInput.auth ?? createFakeAuthClient()
  const services = { ...servicesInput, auth: fake } as AppServices
  const createServices = vi.fn(() => services)
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthApp configResult={configResult} createServices={createServices} />
    </MemoryRouter>,
  )
  return { fake, createServices }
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
    const { createServices } = renderApp({ status: 'unconfigured', problem: 'missing-url' })

    expect(screen.getByRole('alert')).toHaveTextContent('VITE_SUPABASE_URL')
    expect(screen.queryByRole('button', { name: 'Ingresar' })).not.toBeInTheDocument()
    expect(createServices).not.toHaveBeenCalled()
  })

  it('reports an invalid publishable key without initializing the Supabase client', () => {
    const { createServices } = renderApp({
      status: 'unconfigured',
      problem: 'invalid-publishable-key',
    })

    expect(screen.getByRole('alert')).toHaveTextContent('sb_publishable_')
    expect(screen.queryByLabelText('Correo')).not.toBeInTheDocument()
    expect(createServices).not.toHaveBeenCalled()
  })

  it('initializes the app services once from the validated configuration', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const { createServices } = renderApp(configured, fake)

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(createServices).toHaveBeenCalledExactlyOnceWith(configured.config)
  })

  it('uses the explicit deployed composition by default for the validated configuration', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    createDeployedAppServicesMock.mockReturnValueOnce({ auth: fake } as AppServices)
    render(
      <MemoryRouter>
        <AuthApp configResult={configured} />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(createDeployedAppServicesMock).toHaveBeenCalledExactlyOnceWith(configured.config)
  })
})

describe('AuthApp sign-in and role view', () => {
  it('presents a named sign-in form with the original credential semantics', async () => {
    renderApp(configured)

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
    let finish!: (result: InspectionHistoryResult) => void
    const list = vi.fn<InspectionHistoryClient['list']>(() => new Promise((resolve) => { finish = resolve }))
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
    renderApp(configured, { auth: fake, inspectionHistory: { list, read } }, '/inspecciones')
    const heading = { name: 'Historial de inspecciones' }
    const history = await screen.findByRole('heading', heading)
    const historyRegion = screen.getByRole('region', { name: 'Historial administrativo' })
    expect(historyRegion).toContainElement(history)
    expectSectionLink('Historial de inspecciones', '/inspecciones')
    await waitFor(() => expect(list).toHaveBeenCalledExactlyOnceWith({}))
    act(() => fake.emitSession({ id: 'user-b' }))
    await screen.findByText('Rol asignado: Trabajador')
    await act(async () => {
      finish({ ok: true, data: [{
        workerId: '44444444-4444-4444-8444-444444444444',
        assignmentId: '99999999-9999-4999-8999-999999999999',
        attemptId: '11111111-1111-4111-8111-111111111111', attemptNo: 1,
        templateVersionId: '22222222-2222-4222-8222-222222222222',
        title: 'Registro tardío', area: 'vehicles', version: 1,
        items: ['Baliza'], answers: [{ result: 'conforme', observation: null }],
        status: 'submitted', submittedAt: '2026-01-10T15:00:00Z',
      }] })
    })
    expect(screen.queryByRole('heading', heading)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: heading.name })).not.toBeInTheDocument()
    expect(screen.queryByText(/Registro tardío/)).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
  })

  it('mounts the template editor only for the confirmed administrator, not the next worker session', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const templates = {
      list: vi.fn(async () => ({ ok: true as const, data: [] })),
      saveDraft: vi.fn(),
      publish: vi.fn(),
    }
    renderApp(configured, { auth: fake, templates }, '/checklists')
    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    expect(await screen.findByText('No hay plantillas todavía.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()

    act(() => fake.emitSession({ id: 'user-b' }))
    expect(await screen.findByText('Rol asignado: Trabajador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Plantillas' })).not.toBeInTheDocument()
    expect(templates.list).toHaveBeenCalledTimes(1)
  })

  it('shows the Administrador role only after the own profile resolves', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    renderApp(configured, fake)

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
    renderApp(configured, fake)

    await submitCredentials('worker@example.test', 'secret')

    expect(await screen.findByText(/Trabajador/)).toBeInTheDocument()
    expect(screen.queryByText(/Administrador/)).not.toBeInTheDocument()
  })

  it('restores an existing session without showing the sign-in form', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    renderApp(configured, fake)

    expect(await screen.findByText(/Administrador/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ingresar' })).not.toBeInTheDocument()
  })

  it('shows a stable message when credentials are rejected', async () => {
    const fake = createFakeAuthClient({
      signInResult: { ok: false, message: SIGN_IN_ERROR_INVALID_CREDENTIALS },
    })
    renderApp(configured, fake)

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
    const templates = {
      list: vi.fn(async () => ({ ok: true as const, data: [] })),
      saveDraft: vi.fn(),
      publish: vi.fn(),
    }
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    const historyList = vi.fn<InspectionHistoryClient['list']>(async () => ({ ok: true, data: [] }))
    renderApp(configured, {
      auth: fake, templates, assignments,
      inspectionHistory: { list: historyList, read: vi.fn<InspectionHistoryDetailClient['read']>() },
    })

    await screen.findByRole('region', { name: 'Resumen del historial' })
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Plantillas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()
    expect(templates.list).not.toHaveBeenCalled()
    expect(assignments.listPublished).not.toHaveBeenCalled()
    expect(historyList).toHaveBeenCalledExactlyOnceWith({})

    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: 'Checklists' }))
    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('region', { name: 'Resumen del historial' })).not.toBeInTheDocument()
    expect(templates.list).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('link', { name: 'Asignaciones' }))
    expect(await screen.findByRole('heading', { name: 'Asignar checklist' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Asignaciones' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Plantillas' })).not.toBeInTheDocument()
    expect(assignments.listPublished).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('link', { name: 'Historial de inspecciones' }))
    expect(await screen.findByRole('heading', { name: 'Historial de inspecciones' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Historial de inspecciones' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()
    expect(historyList).toHaveBeenCalledTimes(2)
  })

  it('preserves an administrator deep link through sign-in and redirects workers away from it', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    const templates = {
      list: vi.fn(async () => ({ ok: true as const, data: [] })),
      saveDraft: vi.fn(),
      publish: vi.fn(),
    }
    renderApp(configured, { auth: fake, templates }, '/checklists')
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()

    await submitCredentials('admin@example.test', 'secret')
    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Checklists' })).toHaveAttribute('aria-current', 'page')
  })

  it('redirects a worker from an administrator route without reading its data', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-b' },
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
    })
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    const historyList = vi.fn<InspectionHistoryClient['list']>(async () => ({ ok: true, data: [] }))
    renderApp(configured, {
      auth: fake, assignments,
      inspectionHistory: { list: historyList, read: vi.fn<InspectionHistoryDetailClient['read']>() },
    }, '/inspecciones')

    const inboxHeading = await screen.findByRole('heading', { name: 'Mi bandeja' })
    expect(screen.getByRole('link', { name: 'Mi bandeja' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Inicio' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Historial de inspecciones' })).not.toBeInTheDocument()
    expect(historyList).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(assignments.listMine).toHaveBeenCalledTimes(1)
    })

    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: 'Mi bandeja' }))
    expect(screen.getByRole('heading', { name: 'Mi bandeja' })).toBe(inboxHeading)
    expect(assignments.listMine).toHaveBeenCalledTimes(1)
  })

  it('redirects an administrator from the worker inbox to the inspection home', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    const historyList = vi.fn<InspectionHistoryClient['list']>(async () => ({ ok: true, data: [] }))
    renderApp(configured, {
      auth: fake, assignments,
      inspectionHistory: { list: historyList, read: vi.fn<InspectionHistoryDetailClient['read']>() },
    }, '/bandeja')

    expect(await screen.findByRole('region', { name: 'Resumen del historial' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(assignments.listMine).not.toHaveBeenCalled()
    expect(historyList).toHaveBeenCalledExactlyOnceWith({})
  })
})

describe('AuthApp fail-closed role handling', () => {
  it('denies access when the own profile row is missing', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-a': { status: 'missing' } },
      onSignIn: (client) => client.emitSession({ id: 'user-a' }),
    })
    renderApp(configured, fake)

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
    renderApp(configured, fake)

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
    renderApp(configured, fake)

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
    renderApp(configured, fake)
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
    const templates = {
      list: vi.fn(async () => ({ ok: true as const, data: [] })),
      saveDraft: vi.fn(),
      publish: vi.fn(),
    }
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    const historyList = vi.fn<InspectionHistoryClient['list']>(async () => ({ ok: true, data: [] }))
    renderApp(configured, {
      auth: fake, templates, assignments,
      inspectionHistory: { list: historyList, read: vi.fn<InspectionHistoryDetailClient['read']>() },
    }, '/checklists')

    const templatesHeading = await screen.findByRole('heading', { name: 'Plantillas' })
    const templatesRegion = screen.getByRole('region', { name: 'Biblioteca de checklists' })
    expect(templatesRegion).toContainElement(templatesHeading)
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Historial administrativo' })).not.toBeInTheDocument()
    expect(assignments.listPublished).not.toHaveBeenCalled()
    expect(historyList).not.toHaveBeenCalled()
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
    expect(await screen.findByText('No hay plantillas todavía.')).toBeInTheDocument()

    const user = userEvent.setup()
    const menu = screen.getByRole('button', { name: 'Menú PREVEO' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await user.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('link', { name: 'Asignaciones' }))
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    const assignmentsHeading = await screen.findByRole('heading', { name: 'Asignar checklist' })
    const assignmentsRegion = screen.getByRole('region', { name: 'Asignaciones de checklists' })
    expect(assignmentsRegion).toContainElement(assignmentsHeading)
    expect(screen.queryByRole('heading', { name: 'Plantillas' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Asignaciones' })).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Crear asignación' })).not.toBeInTheDocument()
    expect(assignments.listPublished).toHaveBeenCalledTimes(1)
    expect(assignments.listWorkers).toHaveBeenCalledTimes(1)
    expect(historyList).not.toHaveBeenCalled()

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
    expect(screen.queryByRole('heading', { name: 'Plantillas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()
    expect(templates.list).toHaveBeenCalledTimes(1)
    expect(assignments.listPublished).toHaveBeenCalledTimes(1)
    expect(historyList).not.toHaveBeenCalled()
  })

  it('signs out and returns to the sign-in form', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
      onSignOut: (client) => client.emitSession(null),
    })
    renderApp(configured, fake)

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
    renderApp(configured, fake)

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
    renderApp(configured, fake)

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

describe('AuthApp administrator assignment form', () => {
  it('mounts the assignment form only for the confirmed administrator, not the next worker session', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    renderApp(configured, { auth: fake, assignments }, '/asignaciones')
    expect(await screen.findByRole('heading', { name: 'Asignar checklist' })).toBeInTheDocument()
    expect(await screen.findByText('No hay versiones publicadas todavía.')).toBeInTheDocument()

    act(() => fake.emitSession({ id: 'user-b' }))
    expect(await screen.findByText('Rol asignado: Trabajador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Asignar checklist' })).not.toBeInTheDocument()
    expect(assignments.listPublished).toHaveBeenCalledTimes(1)
    expect(assignments.listWorkers).toHaveBeenCalledTimes(1)
    expect(assignments.create).not.toHaveBeenCalled()
  })
})

describe('AuthApp worker assignment inbox', () => {
  const workerRow = {
    id: 'assignment-1', title: 'Montacargas', area: 'vehicles' as const, version: 2, dueOn: '2026-12-12',
  }

  it('never mounts the inbox or reads assignments for the administrator', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
    })
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [workerRow] })),
    }
    renderApp(configured, { auth: fake, assignments })

    expect(await screen.findByText('Rol asignado: Administrador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(assignments.listMine).not.toHaveBeenCalled()
  })

  it('keeps no assignment from the previous worker while the next role resolves', async () => {
    const fake = createFakeAuthClient({ manualProfiles: true, initialSessionUser: { id: 'user-a' } })
    const listMine = vi.fn()
      .mockResolvedValueOnce({ ok: true as const, data: [workerRow] })
      .mockResolvedValueOnce({ ok: true as const, data: [{
        id: 'assignment-2', title: 'Bodega', area: 'premises' as const, version: 1, dueOn: '2026-12-13',
      }] })
    renderApp(configured, { auth: fake, assignments: { listMine } })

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
    expect(listMine).toHaveBeenCalledTimes(2)
  })
})

describe('AuthApp worker inspection reads', () => {
  // No calendar can make these stored dates current, so the chip is deterministic.
  const pendingRow = { id: 'assignment-1', title: 'Montacargas', area: 'vehicles' as const, version: 2, dueOn: '0001-01-01' }
  const laterRow = { id: 'assignment-2', title: 'Bodega', area: 'premises' as const, version: 3, dueOn: '0001-01-02' }

  it('shows the verified worker the pending inbox with its Vencida chip and keeps it from the administrator', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    const inspections = {
      listPending: vi.fn(async () => ({ ok: true as const, data: [pendingRow] })),
      open: vi.fn(async () => ({ ok: false as const, reason: 'stale' as const })),
    }
    renderApp(configured, { auth: fake, assignments, inspections })

    expect(await screen.findByText('Rol asignado: Administrador')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Mi bandeja' })).not.toBeInTheDocument()
    expect(inspections.listPending).not.toHaveBeenCalled()

    act(() => fake.emitSession({ id: 'user-b' }))
    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    const inbox = within(screen.getByRole('region', { name: 'Bandeja del trabajador' }))
    const row = (await inbox.findAllByRole('listitem'))[0]
    expect(row).toHaveTextContent('Vehículos · v2 · Vence el 0001-01-01')
    expect(within(row).getByText('Vencida')).toBeInTheDocument()
    expect(inspections.listPending).toHaveBeenCalledTimes(1)
    expect(assignments.listMine).not.toHaveBeenCalled()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Abrir Montacargas' }))
    expect(inspections.open).toHaveBeenCalledWith('assignment-1')
  })

  it('never shows the previous worker pending response to the next worker', async () => {
    const finishes: Array<(result: Awaited<ReturnType<InspectionsClient['listPending']>>) => void> = []
    const listPending = vi.fn<InspectionsClient['listPending']>(
      () => new Promise((resolve) => { finishes.push(resolve) }),
    )
    const fake = createFakeAuthClient({ manualProfiles: true })
    renderApp(configured, {
      auth: fake,
      assignments: { listMine: vi.fn(async () => ({ ok: true as const, data: [] })) },
      inspections: { listPending, open: vi.fn() },
    })

    await act(async () => { fake.emitSession({ id: 'user-a' }) })
    await act(async () => { fake.completeProfileRequest(0, { status: 'resolved', role: 'worker' }) })
    expect(listPending).toHaveBeenCalledTimes(1)
    await act(async () => { fake.emitSession({ id: 'user-b' }) })
    await act(async () => { fake.completeProfileRequest(1, { status: 'resolved', role: 'worker' }) })
    expect(listPending).toHaveBeenCalledTimes(2)

    finishes[1]({ ok: true, data: [laterRow] })
    expect(await screen.findByText('Bodega')).toBeInTheDocument()
    finishes[0]({ ok: true, data: [pendingRow] })
    await Promise.resolve()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(screen.getByText('Bodega')).toBeInTheDocument()
  })

  it('keeps the overdue inbox without an Abrir action for a worker with no inspection adapter', async () => {
    const fake = createFakeAuthClient({
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
      onSignIn: (client) => client.emitSession({ id: 'user-b' }),
    })
    const listMine = vi.fn(async () => ({ ok: true as const, data: [pendingRow] }))
    renderApp(configured, { auth: fake, assignments: { listMine } })

    await submitCredentials('worker@example.test', 'secret')

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    const inbox = within(screen.getByRole('region', { name: 'Bandeja del trabajador' }))
    const row = (await inbox.findAllByRole('listitem'))[0]
    expect(within(row).getByText('Vencida')).toBeInTheDocument()
    expect(listMine).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /^Abrir / })).not.toBeInTheDocument()
  })
})

describe('AuthApp inspection history detail routes', () => {
  const detailAttempt: InspectionHistoryAttempt = {
    workerId: '44444444-4444-4444-8444-444444444444',
    assignmentId: '99999999-9999-4999-8999-999999999999',
    attemptId: '11111111-1111-4111-8111-111111111111',
    attemptNo: 1,
    templateVersionId: '22222222-2222-4222-8222-222222222222',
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
  const adminAuth = () => createFakeAuthClient({
    initialSessionUser: { id: 'user-a' },
    profileResponses: { 'user-a': { status: 'resolved', role: 'admin' } },
  })

  it('opens the canonical detail from a summary article and keeps list search on navigation and back', async () => {
    const fake = adminAuth()
    const list = vi.fn<InspectionHistoryClient['list']>(async () => ({ ok: true, data: [detailAttempt] }))
    const read = vi.fn<InspectionHistoryDetailClient['read']>(async () => ({ ok: true, data: detailAttempt }))
    const search = `?workerId=${detailAttempt.workerId}&area=vehicles`
    renderApp(configured, { auth: fake, inspectionHistory: { list, read } }, `/inspecciones${search}`)

    const article = await screen.findByRole('article')
    expect(within(article).queryByText(/Ajustar freno/)).not.toBeInTheDocument()
    const link = within(article).getByRole('link')
    expect(link).toHaveAttribute('href', `/inspecciones/${detailAttempt.attemptId}${search}`)

    const user = userEvent.setup()
    await user.click(link)

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(read).toHaveBeenCalledExactlyOnceWith(detailAttempt.attemptId)
    expect(list).toHaveBeenCalledExactlyOnceWith({ area: 'vehicles', workerId: detailAttempt.workerId })
    expect(screen.getByText('Observación: Ajustar freno')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones${search}`,
    )
  })

  it('loads an administrator direct detail entry by exact id without reading the list', async () => {
    const fake = adminAuth()
    const list = vi.fn<InspectionHistoryClient['list']>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>(async () => ({ ok: true, data: detailAttempt }))
    renderApp(
      configured,
      { auth: fake, inspectionHistory: { list, read } },
      `/inspecciones/${detailAttempt.attemptId}?area=vehicles`,
    )

    const detailRegion = await screen.findByRole('region', { name: 'Detalle de inspección' })
    expect(await within(detailRegion).findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(within(detailRegion).getByText('Freno: No conforme')).toBeInTheDocument()
    expect(within(detailRegion).getByText('Observación: Ajustar freno')).toBeInTheDocument()
    expect(read).toHaveBeenCalledExactlyOnceWith(detailAttempt.attemptId)
    expect(list).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      '/inspecciones?area=vehicles',
    )
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  it('redirects an old attempt hash on the history route to its canonical detail with search preserved', async () => {
    const fake = adminAuth()
    const list = vi.fn<InspectionHistoryClient['list']>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>(async () => ({ ok: true, data: detailAttempt }))
    renderApp(
      configured,
      { auth: fake, inspectionHistory: { list, read } },
      `/inspecciones?workerId=${detailAttempt.workerId}#inspection-attempt-${detailAttempt.attemptId}`,
    )

    expect(await screen.findByRole('heading', { name: 'Montacargas' })).toBeInTheDocument()
    expect(read).toHaveBeenCalledExactlyOnceWith(detailAttempt.attemptId)
    expect(list).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Volver al historial' })).toHaveAttribute(
      'href',
      `/inspecciones?workerId=${detailAttempt.workerId}`,
    )
  })

  it('redirects a worker away from the detail route without reading history or detail', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-b' },
      profileResponses: { 'user-b': { status: 'resolved', role: 'worker' } },
    })
    const list = vi.fn<InspectionHistoryClient['list']>()
    const read = vi.fn<InspectionHistoryDetailClient['read']>()
    const assignments = {
      listPublished: vi.fn(async () => ({ ok: true as const, data: [] })),
      listWorkers: vi.fn(async () => ({ ok: true as const, data: [] })),
      create: vi.fn(),
      listMine: vi.fn(async () => ({ ok: true as const, data: [] })),
    }
    renderApp(
      configured,
      { auth: fake, assignments, inspectionHistory: { list, read } },
      `/inspecciones/${detailAttempt.attemptId}`,
    )

    expect(await screen.findByRole('heading', { name: 'Mi bandeja' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Detalle de inspección' })).not.toBeInTheDocument()
    expect(screen.queryByText('Montacargas')).not.toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })

  it('does not mount the detail route for an administrator without history capability', async () => {
    const fake = adminAuth()
    renderApp(configured, { auth: fake }, `/inspecciones/${detailAttempt.attemptId}`)

    expect(await screen.findByText('Rol asignado: Administrador')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Detalle de inspección' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
  })

  it('never shows a previous administrator session detail result to the next session', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-a' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'admin' },
      },
    })
    const pending: Array<{
      resolve: (result: Awaited<ReturnType<InspectionHistoryDetailClient['read']>>) => void
    }> = []
    const read = vi.fn<InspectionHistoryDetailClient['read']>(
      () => new Promise((resolve) => { pending.push({ resolve }) }),
    )
    const list = vi.fn<InspectionHistoryClient['list']>()
    renderApp(
      configured,
      { auth: fake, inspectionHistory: { list, read } },
      `/inspecciones/${detailAttempt.attemptId}`,
    )
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))

    act(() => fake.emitSession({ id: 'user-b' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(pending).toHaveLength(2)

    await act(async () => pending[1].resolve({
      ok: true, data: { ...detailAttempt, title: 'Bodega' },
    }))
    expect(await screen.findByRole('heading', { name: 'Bodega' })).toBeInTheDocument()

    await act(async () => pending[0].resolve({
      ok: true, data: detailAttempt,
    }))
    expect(screen.getByRole('heading', { name: 'Bodega' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Montacargas' })).not.toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
  })
})
