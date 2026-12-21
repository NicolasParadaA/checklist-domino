import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { InspectionHistoryClient, InspectionHistoryResult } from '../inspections/inspectionHistoryClient'
import type { SupabaseConfigResult } from '../lib/supabaseConfig'
import { createFakeAuthClient } from '../test/fakeAuthClient'
import { AuthApp } from './AuthApp'
import { SIGN_IN_ERROR_INVALID_CREDENTIALS } from './authClient'

const configured: SupabaseConfigResult = {
  status: 'configured',
  config: {
    url: 'https://demo-project.supabase.co',
    publishableKey: 'sb_publishable_demo',
  },
}

function renderApp(configResult: SupabaseConfigResult, fake = createFakeAuthClient()) {
  const createAuthClient = vi.fn(() => fake)
  render(<AuthApp configResult={configResult} createAuthClient={createAuthClient} />)
  return { fake, createAuthClient }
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
    const { createAuthClient } = renderApp({ status: 'unconfigured', problem: 'missing-url' })

    expect(screen.getByRole('alert')).toHaveTextContent('VITE_SUPABASE_URL')
    expect(screen.queryByRole('button', { name: 'Ingresar' })).not.toBeInTheDocument()
    expect(createAuthClient).not.toHaveBeenCalled()
  })

  it('reports an invalid publishable key without initializing the Supabase client', () => {
    const { createAuthClient } = renderApp({
      status: 'unconfigured',
      problem: 'invalid-publishable-key',
    })

    expect(screen.getByRole('alert')).toHaveTextContent('sb_publishable_')
    expect(screen.queryByLabelText('Correo')).not.toBeInTheDocument()
    expect(createAuthClient).not.toHaveBeenCalled()
  })
})

describe('AuthApp sign-in and role view', () => {
  it('never displays an administrator history response after switching to a worker', async () => {
    const fake = createFakeAuthClient({
      initialSessionUser: { id: 'user-b' },
      profileResponses: {
        'user-a': { status: 'resolved', role: 'admin' },
        'user-b': { status: 'resolved', role: 'worker' },
      },
    })
    let finish!: (result: InspectionHistoryResult) => void
    const list = vi.fn<InspectionHistoryClient['list']>(() => new Promise((resolve) => { finish = resolve }))
    renderApp(configured, Object.assign(fake, { inspectionHistory: { list } }))
    const heading = { name: 'Historial de inspecciones' }
    await screen.findByText('Rol asignado: Trabajador')
    expect(screen.queryByRole('heading', heading)).not.toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()

    act(() => fake.emitSession({ id: 'user-a' }))
    expect(await screen.findByRole('heading', heading)).toBeInTheDocument()
    expect(list).toHaveBeenCalledExactlyOnceWith({})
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
    expect(screen.queryByText(/Registro tardío/)).not.toBeInTheDocument()
    expect(list).toHaveBeenCalledTimes(1)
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
    renderApp(configured, Object.assign(fake, { templates }))
    expect(await screen.findByRole('heading', { name: 'Plantillas' })).toBeInTheDocument()
    expect(await screen.findByText('No hay plantillas todavía.')).toBeInTheDocument()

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
    renderApp(configured, Object.assign(fake, { assignments }))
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
    renderApp(configured, Object.assign(fake, { assignments }))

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
    renderApp(configured, Object.assign(fake, { assignments: { listMine } }))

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
