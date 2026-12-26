export { APP_ROLE_LABELS, isAppRole, type AppRole } from './model/appRole'
export {
  PROFILE_SELECT,
  PROFILE_TABLE,
  PROFILE_USER_ID_COLUMN,
  parseProfileRow,
  type AuthProfile,
} from './api/appProfile'
export {
  SIGN_IN_ERROR_GENERIC,
  SIGN_IN_ERROR_INVALID_CREDENTIALS,
  createAuthClient,
  type AuthClient,
  type AuthSessionListener,
  type AuthSessionUser,
  type SignInResult,
  type SignOutResult,
  type SupabaseClientFactory,
} from './api/authClient'
export {
  useAuthSession,
  type ActiveSessionState,
  type AuthSession,
  type AuthSessionState,
  type ProfileDenialReason,
} from './hooks/useAuthSession'
