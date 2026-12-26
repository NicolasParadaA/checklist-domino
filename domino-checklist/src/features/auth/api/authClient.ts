import type { SupabaseClient } from '@supabase/supabase-js'
import { parseProfileRow, PROFILE_SELECT, PROFILE_TABLE, PROFILE_USER_ID_COLUMN, type AuthProfile } from './appProfile'

export const SIGN_IN_ERROR_INVALID_CREDENTIALS = 'Correo o contraseña incorrectos.'
export const SIGN_IN_ERROR_GENERIC = 'No se pudo iniciar sesión. Inténtalo de nuevo.'

export type AuthSessionUser = {
  readonly id: string
}

export type SignInResult = { readonly ok: true } | { readonly ok: false; readonly message: string }

export type SignOutResult = { readonly ok: true } | { readonly ok: false }

export type AuthSessionListener = (user: AuthSessionUser | null) => void

export type AuthClient = {
  signIn(email: string, password: string): Promise<SignInResult>
  signOut(): Promise<SignOutResult>
  subscribe(listener: AuthSessionListener): () => void
  fetchOwnProfile(userId: string): Promise<AuthProfile>
}

/**
 * Auth-only adapter over an already configured Supabase client. The role
 * always comes from `public.app_profiles`, never from the browser.
 */
export function createAuthClient(client: SupabaseClient): AuthClient {
  return {
    async signIn(email, password) {
      try {
        const { error } = await client.auth.signInWithPassword({ email, password })
        if (!error) return { ok: true }
        return {
          ok: false,
          message:
            error.code === 'invalid_credentials'
              ? SIGN_IN_ERROR_INVALID_CREDENTIALS
              : SIGN_IN_ERROR_GENERIC,
        }
      } catch {
        return { ok: false, message: SIGN_IN_ERROR_GENERIC }
      }
    },

    async signOut() {
      try {
        const { error } = await client.auth.signOut()
        return error ? { ok: false } : { ok: true }
      } catch {
        return { ok: false }
      }
    },

    subscribe(listener) {
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        // Keep this callback synchronous: auth calls made here would deadlock.
        const userId = session?.user?.id
        listener(userId ? { id: userId } : null)
      })
      return () => {
        data.subscription.unsubscribe()
      }
    },

    async fetchOwnProfile(userId) {
      try {
        const { data, error } = await client
          .from(PROFILE_TABLE)
          .select(PROFILE_SELECT)
          .eq(PROFILE_USER_ID_COLUMN, userId)
          .maybeSingle()
        if (error) return { status: 'error' }
        return parseProfileRow(data, userId)
      } catch {
        return { status: 'error' }
      }
    },
  }
}
