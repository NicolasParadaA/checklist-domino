export const SUPABASE_URL_VARIABLE = 'VITE_SUPABASE_URL'
export const SUPABASE_PUBLISHABLE_KEY_VARIABLE = 'VITE_SUPABASE_PUBLISHABLE_KEY'
export const PUBLISHABLE_KEY_PREFIX = 'sb_publishable_'

export type SupabaseEnv = {
  readonly VITE_SUPABASE_URL?: unknown
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: unknown
}

export type SupabaseConfig = {
  readonly url: string
  readonly publishableKey: string
}

export type SupabaseConfigProblem =
  | 'missing-url'
  | 'invalid-url'
  | 'missing-publishable-key'
  | 'invalid-publishable-key'

export type SupabaseConfigResult =
  | { readonly status: 'configured'; readonly config: SupabaseConfig }
  | { readonly status: 'unconfigured'; readonly problem: SupabaseConfigProblem }

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isHttpsOrigin(value: string): boolean {
  if (/\s/.test(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.length > 0
  } catch {
    return false
  }
}

/**
 * Reads the owner-managed Vite variables. Values are never logged: an invalid
 * configuration fails closed and the caller must not initialize the SDK.
 */
export function readSupabaseConfig(env: SupabaseEnv): SupabaseConfigResult {
  const url = readString(env.VITE_SUPABASE_URL)
  if (url.length === 0) {
    return { status: 'unconfigured', problem: 'missing-url' }
  }
  if (!isHttpsOrigin(url)) {
    return { status: 'unconfigured', problem: 'invalid-url' }
  }

  const publishableKey = readString(env.VITE_SUPABASE_PUBLISHABLE_KEY)
  if (publishableKey.length === 0) {
    return { status: 'unconfigured', problem: 'missing-publishable-key' }
  }
  if (
    !publishableKey.startsWith(PUBLISHABLE_KEY_PREFIX) ||
    publishableKey.length === PUBLISHABLE_KEY_PREFIX.length
  ) {
    return { status: 'unconfigured', problem: 'invalid-publishable-key' }
  }

  return { status: 'configured', config: { url, publishableKey } }
}
