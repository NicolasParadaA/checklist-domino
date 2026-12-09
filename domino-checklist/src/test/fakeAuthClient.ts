import type { AuthClient, AuthSessionUser, SignInResult, SignOutResult } from '../auth/authClient'
import type { AuthProfile } from '../auth/appProfile'

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
}

export type FakeAuthClientCalls = {
  signIn: Array<{ email: string; password: string }>
  signOut: number
  unsubscribes: number
}

export type FakeAuthClient = AuthClient & {
  readonly calls: FakeAuthClientCalls
  emitSession(user: AuthSessionUser | null): void
  completeProfileRequest(index: number, profile: AuthProfile): void
  pendingProfileRequests(): string[]
}

export type FakeAuthClientOptions = {
  initialSessionUser?: AuthSessionUser | null
  profileResponses?: Record<string, AuthProfile>
  manualProfiles?: boolean
  signInResult?: SignInResult
  signOutResult?: SignOutResult
  onSignIn?: (fake: FakeAuthClient) => void
  onSignOut?: (fake: FakeAuthClient) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

/**
 * Deterministic stand-in for the Supabase-backed client. It never performs
 * network calls, so tests never claim live authentication verification.
 */
export function createFakeAuthClient(options: FakeAuthClientOptions = {}): FakeAuthClient {
  const listeners = new Set<(user: AuthSessionUser | null) => void>()
  const profileResponses = new Map<string, AuthProfile>(Object.entries(options.profileResponses ?? {}))
  const pendingProfiles: Array<{ userId: string; request: Deferred<AuthProfile> }> = []
  const calls: FakeAuthClientCalls = { signIn: [], signOut: 0, unsubscribes: 0 }
  const manualProfiles = options.manualProfiles ?? false

  const fake: FakeAuthClient = {
    calls,
    async signIn(email, password) {
      calls.signIn.push({ email, password })
      const result = options.signInResult ?? { ok: true }
      if (result.ok) options.onSignIn?.(fake)
      return result
    },
    async signOut() {
      calls.signOut += 1
      const result = options.signOutResult ?? { ok: true }
      if (result.ok) options.onSignOut?.(fake)
      return result
    },
    subscribe(listener) {
      listeners.add(listener)
      // The real adapter emits INITIAL_SESSION even when no session exists.
      listener(options.initialSessionUser ?? null)
      return () => {
        calls.unsubscribes += 1
        listeners.delete(listener)
      }
    },
    fetchOwnProfile(userId) {
      const known = profileResponses.get(userId)
      if (!manualProfiles && known) return Promise.resolve(known)
      const request = deferred<AuthProfile>()
      pendingProfiles.push({ userId, request })
      return request.promise
    },
    emitSession(user) {
      for (const listener of [...listeners]) listener(user)
    },
    completeProfileRequest(index, profile) {
      const pending = pendingProfiles[index]
      if (!pending) throw new Error(`No pending profile request at index ${index}`)
      pending.request.resolve(profile)
    },
    pendingProfileRequests() {
      return pendingProfiles.map((pending) => pending.userId)
    },
  }

  return fake
}
