import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { SupabaseConfig } from '../../../shared/config/supabaseConfig'
import {
  createAuthClient,
  SIGN_IN_ERROR_GENERIC,
  SIGN_IN_ERROR_INVALID_CREDENTIALS,
} from './authClient'

const config: SupabaseConfig = {
  url: 'https://demo-project.supabase.co',
  publishableKey: 'sb_publishable_demo',
}

type Backend = ReturnType<typeof createBackend>

function createBackend() {
  const state = {
    signInError: null as { message: string; code?: string } | null,
    signOutError: null as unknown,
    profileResponse: { data: null, error: null } as { data: unknown; error: unknown },
    authListener: null as ((event: string, session: unknown) => void) | null,
    calls: {
      signIn: [] as Array<{ email: string; password: string }>,
      signOut: 0,
      subscribes: 0,
      unsubscribes: 0,
      from: [] as string[],
      select: [] as string[],
      eq: [] as Array<[string, string]>,
      maybeSingle: 0,
      rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
    },
  }

  const query = {
    select(columns: string) {
      state.calls.select.push(columns)
      return query
    },
    eq(column: string, value: string) {
      state.calls.eq.push([column, value])
      return query
    },
    async maybeSingle() {
      state.calls.maybeSingle += 1
      return state.profileResponse
    },
  }

  const client = {
    auth: {
      async signInWithPassword(credentials: { email: string; password: string }) {
        state.calls.signIn.push(credentials)
        return { data: {}, error: state.signInError }
      },
      async signOut() {
        state.calls.signOut += 1
        return { data: null, error: state.signOutError }
      },
      onAuthStateChange(callback: (event: string, session: unknown) => void) {
        state.calls.subscribes += 1
        state.authListener = callback
        return {
          data: {
            subscription: {
              unsubscribe() {
                state.calls.unsubscribes += 1
              },
            },
          },
        }
      },
    },
    from(table: string) {
      state.calls.from.push(table)
      return query
    },
    rpc(name: string, args: Record<string, unknown>) {
      state.calls.rpc.push({ name, args })
      return {
        order() { return this },
        async range() { return { data: [], error: null, count: 0 } },
      }
    },
  }

  return { state, client }
}

function createClientUnderTest(backend: Backend) {
  const factoryCalls: Array<{ url: string; publishableKey: string }> = []
  const authClient = createAuthClient(config, (url, publishableKey) => {
    factoryCalls.push({ url, publishableKey })
    return backend.client as unknown as SupabaseClient
  })
  return { authClient, factoryCalls }
}

describe('createAuthClient', () => {
  it('passes the configured URL and publishable key to the Supabase client', () => {
    const backend = createBackend()
    const { factoryCalls } = createClientUnderTest(backend)
    expect(factoryCalls).toEqual([
      { url: 'https://demo-project.supabase.co', publishableKey: 'sb_publishable_demo' },
    ])
  })

  it('binds inspection history to the same factory-created session client', async () => {
    const backend = createBackend()
    const { authClient, factoryCalls } = createClientUnderTest(backend)

    expect(authClient.inspectionHistory).toBeDefined()
    await expect(authClient.inspectionHistory?.list()).resolves.toEqual({ ok: true, data: [] })
    expect(factoryCalls).toHaveLength(1)
    expect(backend.state.calls.rpc).toEqual([{
      name: 'checklist_inspection_history',
      args: { p_area: null, p_from: null, p_to: null, p_worker_id: null },
    }])
    expect(backend.state.calls.signIn).toEqual([])
    expect(backend.state.calls.signOut).toBe(0)
    expect(backend.state.calls.from).toEqual([])
  })

  it('signs in with the submitted email and password', async () => {
    const backend = createBackend()
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.signIn('admin@example.test', 'secret')).resolves.toEqual({ ok: true })
    expect(backend.state.calls.signIn).toEqual([
      { email: 'admin@example.test', password: 'secret' },
    ])
  })

  it('maps invalid credentials to a stable message', async () => {
    const backend = createBackend()
    backend.state.signInError = { message: 'Invalid login credentials', code: 'invalid_credentials' }
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.signIn('admin@example.test', 'wrong')).resolves.toEqual({
      ok: false,
      message: SIGN_IN_ERROR_INVALID_CREDENTIALS,
    })
  })

  it('does not surface raw Supabase sign-in errors', async () => {
    const backend = createBackend()
    backend.state.signInError = { message: 'Email not confirmed', code: 'email_not_confirmed' }
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.signIn('admin@example.test', 'secret')).resolves.toEqual({
      ok: false,
      message: SIGN_IN_ERROR_GENERIC,
    })
  })

  it('forwards auth sessions and unsubscribes synchronously', () => {
    const backend = createBackend()
    const { authClient } = createClientUnderTest(backend)
    const sessions: Array<{ id: string } | null> = []

    const unsubscribe = authClient.subscribe((user) => {
      sessions.push(user)
    })

    backend.state.authListener?.('SIGNED_IN', {
      user: { id: 'user-a', email: 'admin@example.test' },
    })
    backend.state.authListener?.('SIGNED_OUT', null)

    expect(sessions).toEqual([{ id: 'user-a' }, null])

    unsubscribe()
    expect(backend.state.calls.unsubscribes).toBe(1)
  })

  it('queries only the signed-in user row of public.app_profiles', async () => {
    const backend = createBackend()
    backend.state.profileResponse = {
      data: { user_id: 'user-a', role: 'admin' },
      error: null,
    }
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.fetchOwnProfile('user-a')).resolves.toEqual({
      status: 'resolved',
      role: 'admin',
    })
    expect(backend.state.calls.from).toEqual(['app_profiles'])
    expect(backend.state.calls.select).toEqual(['user_id, role'])
    expect(backend.state.calls.eq).toEqual([['user_id', 'user-a']])
    expect(backend.state.calls.maybeSingle).toBe(1)
  })

  it('denies access when the profile row is missing', async () => {
    const backend = createBackend()
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.fetchOwnProfile('user-a')).resolves.toEqual({ status: 'missing' })
  })

  it('denies access when the profile query fails', async () => {
    const backend = createBackend()
    backend.state.profileResponse = { data: null, error: { message: 'permission denied' } }
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.fetchOwnProfile('user-a')).resolves.toEqual({ status: 'error' })
  })

  it('denies access for a role outside the contract', async () => {
    const backend = createBackend()
    backend.state.profileResponse = { data: { user_id: 'user-a', role: 'owner' }, error: null }
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.fetchOwnProfile('user-a')).resolves.toEqual({
      status: 'invalid-role',
    })
  })

  it('reports a failed sign-out without hiding the session', async () => {
    const backend = createBackend()
    backend.state.signOutError = { message: 'network error' }
    const { authClient } = createClientUnderTest(backend)

    await expect(authClient.signOut()).resolves.toEqual({ ok: false })
    expect(backend.state.calls.signOut).toBe(1)
  })
})
