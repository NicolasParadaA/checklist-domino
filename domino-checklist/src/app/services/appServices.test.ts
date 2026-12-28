import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseConfig } from '../../shared/config/supabaseConfig'
import { createAppServices } from './appServices'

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
