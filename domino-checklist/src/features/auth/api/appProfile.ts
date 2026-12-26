import { isAppRole, type AppRole } from '../model/appRole'

export const PROFILE_TABLE = 'app_profiles'
export const PROFILE_SELECT = 'user_id, role'
export const PROFILE_USER_ID_COLUMN = 'user_id'

export type AuthProfile =
  | { readonly status: 'resolved'; readonly role: AppRole }
  | { readonly status: 'missing' }
  | { readonly status: 'invalid-role' }
  | { readonly status: 'error' }

type ProfileRow = {
  user_id?: unknown
  role?: unknown
}

/**
 * Maps a row returned by `public.app_profiles` to an allowed role. Anything
 * unexpected fails closed: the browser never supplies the role, and a row for
 * another user is treated as an error instead of being displayed.
 */
export function parseProfileRow(row: unknown, expectedUserId: string): AuthProfile {
  if (row === null || row === undefined) return { status: 'missing' }
  if (typeof row !== 'object') return { status: 'invalid-role' }

  const { user_id: rowUserId, role } = row as ProfileRow
  if (rowUserId !== expectedUserId) return { status: 'error' }
  if (!isAppRole(role)) return { status: 'invalid-role' }

  return { status: 'resolved', role }
}
