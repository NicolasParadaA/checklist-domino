import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppRole } from '../model/appRole'
import type { AuthClient, AuthSessionUser, SignInResult, SignOutResult } from '../api/authClient'

export type ProfileDenialReason = 'missing' | 'invalid-role' | 'error'

export type AuthSessionState =
  | { readonly status: 'initializing' }
  | { readonly status: 'signed-out' }
  | { readonly status: 'resolving-role'; readonly userId: string }
  | { readonly status: 'authenticated'; readonly userId: string; readonly role: AppRole }
  | { readonly status: 'profile-denied'; readonly userId: string; readonly reason: ProfileDenialReason }

export type ActiveSessionState = Extract<
  AuthSessionState,
  { status: 'resolving-role' | 'authenticated' | 'profile-denied' }
>

export type AuthSession = {
  state: AuthSessionState
  signIn(email: string, password: string): Promise<SignInResult>
  signOut(): Promise<SignOutResult>
}

/**
 * Session state machine. The role is resolved from `public.app_profiles` after
 * an auth event and is never reused across users: a session for another user
 * clears the settled role before anything else renders.
 */
export function useAuthSession(client: AuthClient): AuthSession {
  const [state, setState] = useState<AuthSessionState>({ status: 'initializing' })
  const currentUserId = useRef<string | null>(null)
  const settled = useRef<{ userId: string; state: AuthSessionState } | null>(null)

  const applySession = useCallback((user: AuthSessionUser | null) => {
    const userId = user?.id ?? null
    if (userId === null) {
      currentUserId.current = null
      settled.current = null
      setState({ status: 'signed-out' })
      return
    }

    const isSameUser = currentUserId.current === userId
    currentUserId.current = userId

    if (isSameUser && settled.current?.userId === userId) {
      setState(settled.current.state)
      return
    }

    settled.current = null
    setState({ status: 'resolving-role', userId })
  }, [])

  useEffect(() => {
    // Supabase emits the restored session (INITIAL_SESSION) on subscribe.
    return client.subscribe((user) => {
      applySession(user)
    })
  }, [client, applySession])

  const resolvingUserId = state.status === 'resolving-role' ? state.userId : null

  useEffect(() => {
    if (resolvingUserId === null) return

    let cancelled = false
    void client.fetchOwnProfile(resolvingUserId).then((profile) => {
      if (cancelled) return
      if (currentUserId.current !== resolvingUserId) return

      const next: AuthSessionState =
        profile.status === 'resolved'
          ? { status: 'authenticated', userId: resolvingUserId, role: profile.role }
          : { status: 'profile-denied', userId: resolvingUserId, reason: profile.status }

      settled.current = { userId: resolvingUserId, state: next }
      setState(next)
    })

    return () => {
      cancelled = true
    }
  }, [client, resolvingUserId])

  const signIn = useCallback(
    (email: string, password: string) => client.signIn(email, password),
    [client],
  )

  const signOut = useCallback(async () => {
    const result = await client.signOut()
    if (result.ok) {
      // The SDK also emits SIGNED_OUT; clearing here keeps the stale role gone
      // even if the caller never receives that event.
      applySession(null)
    }
    return result
  }, [client, applySession])

  return { state, signIn, signOut }
}
