import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseConfig } from '../../shared/config/supabaseConfig'
import { createAppServices, createDeployedAppServices } from './appServices'

const config: SupabaseConfig = {
  url: 'https://demo-project.supabase.co',
  publishableKey: 'sb_publishable_demo',
}

type Backend = ReturnType<typeof createBackend>

function createBackend() {
  const state = {
    calls: {
      signIn: [] as Array<{ email: string; password: string }>,
      signOut: 0,
      rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
      from: [] as string[],
    },
  }

  const client = {
    auth: {
      async signInWithPassword(credentials: { email: string; password: string }) {
        state.calls.signIn.push(credentials)
        return { data: {}, error: null }
      },
      async signOut() {
        state.calls.signOut += 1
        return { data: null, error: null }
      },
      onAuthStateChange() {
        return {
          data: {
            subscription: {
              unsubscribe() {},
            },
          },
        }
      },
    },
    from(table: string) {
      state.calls.from.push(table)
      throw new Error('No feature query is expected during composition')
    },
    rpc(name: string, args: Record<string, unknown>) {
      state.calls.rpc.push({ name, args })
      if (name === 'checklist_template_v2_list'
        || name === 'checklist_assignment_v2_published'
        || name === 'checklist_assignment_workers') {
        return Promise.resolve({ data: [], error: null })
      }
      return {
        order() {
          return this
        },
        async range() {
          return { data: [], error: null, count: 0 }
        },
      }
    },
  }

  return { state, client }
}

function createServicesUnderTest(backend: Backend) {
  const factory = vi.fn(() => backend.client as unknown as SupabaseClient)
  const services = createAppServices(config, factory)
  return { services, factory }
}

describe('createAppServices', () => {
  it('creates one Supabase client for the configured project and shares it across adapters', async () => {
    const backend = createBackend()
    const { services, factory } = createServicesUnderTest(backend)

    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
    expect(services.auth).toBeDefined()
    expect(services.templates).toBeDefined()
    expect(services.assignments).toBeDefined()
    expect(services.inspections).toBeDefined()
    expect(services.inspectionHistory).toBeDefined()
    expect(services.versionedInspections).toBeUndefined()
    expect(services.versionedAdministration).toBeUndefined()
    expect(backend.state.calls.rpc).toEqual([])

    await expect(services.auth.signIn('admin@example.test', 'secret')).resolves.toEqual({ ok: true })
    await expect(services.inspectionHistory?.list()).resolves.toEqual({ ok: true, data: [] })

    expect(factory).toHaveBeenCalledTimes(1)
    expect(backend.state.calls.signIn).toEqual([
      { email: 'admin@example.test', password: 'secret' },
    ])
    expect(backend.state.calls.signOut).toBe(0)
    expect(backend.state.calls.from).toEqual([])
    expect(backend.state.calls.rpc).toEqual([{
      name: 'checklist_inspection_history',
      args: { p_area: null, p_from: null, p_to: null, p_worker_id: null },
    }])
  })

  it('does not compose versioned administration when explicitly disabled', () => {
    const backend = createBackend()
    const factory = vi.fn(() => backend.client as unknown as SupabaseClient)
    const services = createAppServices(config, factory, { versionedAdministration: false })

    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
    expect(services.versionedAdministration).toBeUndefined()
    expect(backend.state.calls).toEqual({ signIn: [], signOut: 0, rpc: [], from: [] })
  })

  it('only composes the versioned administration lane on explicit opt-in with the shared client and no probing', async () => {
    const backend = createBackend()
    const factory = vi.fn(() => backend.client as unknown as SupabaseClient)
    const services = createAppServices(config, factory, { versionedAdministration: true })

    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
    expect(backend.state.calls).toEqual({ signIn: [], signOut: 0, rpc: [], from: [] })
    expect(services.templates).toBeDefined()
    expect(services.assignments).toBeDefined()
    expect(services.versionedInspections).toBeUndefined()
    expect(services.versionedAdministration).toBeDefined()
    expect(services.versionedAdministration?.templates).toBeDefined()
    expect(services.versionedAdministration?.assignments).toBeDefined()

    await expect(services.versionedAdministration?.templates.list())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration?.assignments.listPublished())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration?.assignments.listWorkers())
      .resolves.toEqual({ ok: true, data: [] })

    expect(factory).toHaveBeenCalledTimes(1)
    expect(backend.state.calls.from).toEqual([])
    expect(backend.state.calls.rpc).toEqual([
      { name: 'checklist_template_v2_list', args: undefined },
      { name: 'checklist_assignment_v2_published', args: undefined },
      { name: 'checklist_assignment_workers', args: undefined },
    ])
  })

  it('only composes the versioned inspection adapters on explicit opt-in without probing', async () => {
    const backend = createBackend()
    const factory = vi.fn(() => backend.client as unknown as SupabaseClient)
    const services = createAppServices(config, factory, { versionedInspections: true })

    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
    expect(backend.state.calls).toEqual({ signIn: [], signOut: 0, rpc: [], from: [] })
    expect(services.inspections).toBeDefined()
    expect(services.inspectionHistory).toBeDefined()
    expect(services.versionedInspections).toBeDefined()

    await expect(services.versionedInspections?.worker.listPending()).resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedInspections?.history.list()).resolves.toEqual({ ok: true, data: [] })
    expect(factory).toHaveBeenCalledTimes(1)
    expect(backend.state.calls.rpc).toEqual([
      { name: 'checklist_inspection_v2_pending', args: undefined },
      { name: 'checklist_inspection_history_v2', args: { p_area: null, p_from: null, p_to: null, p_worker_id: null } },
    ])
  })
})

describe('createDeployedAppServices', () => {
  it('composes both versioned lanes on one shared client without probing', async () => {
    const backend = createBackend()
    const factory = vi.fn(() => backend.client as unknown as SupabaseClient)
    const services = createDeployedAppServices(config, factory)

    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
    expect(backend.state.calls).toEqual({ signIn: [], signOut: 0, rpc: [], from: [] })
    expect(services.auth).toBeDefined()
    expect(services.templates).toBeDefined()
    expect(services.assignments).toBeDefined()
    expect(services.inspections).toBeDefined()
    expect(services.inspectionHistory).toBeDefined()
    expect(services.versionedInspections?.worker).toBeDefined()
    expect(services.versionedInspections?.history).toBeDefined()
    expect(services.versionedAdministration?.templates).toBeDefined()
    expect(services.versionedAdministration?.assignments).toBeDefined()

    await expect(services.versionedAdministration?.templates.list())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration?.assignments.listPublished())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedAdministration?.assignments.listWorkers())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedInspections?.worker.listPending())
      .resolves.toEqual({ ok: true, data: [] })
    await expect(services.versionedInspections?.history.list())
      .resolves.toEqual({ ok: true, data: [] })

    expect(factory).toHaveBeenCalledTimes(1)
    expect(backend.state.calls.from).toEqual([])
    expect(backend.state.calls.rpc).toEqual([
      { name: 'checklist_template_v2_list', args: undefined },
      { name: 'checklist_assignment_v2_published', args: undefined },
      { name: 'checklist_assignment_workers', args: undefined },
      { name: 'checklist_inspection_v2_pending', args: undefined },
      { name: 'checklist_inspection_history_v2', args: { p_area: null, p_from: null, p_to: null, p_worker_id: null } },
    ])
  })
})
