import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { SupabaseConfig } from '../config/supabaseConfig'

export type SupabaseClientFactory = (
  url: string,
  publishableKey: string,
) => SupabaseClient

const defaultSupabaseClientFactory: SupabaseClientFactory = (url, publishableKey) =>
  createClient(url, publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })

/**
 * Browser client boundary for the demo project. The publishable key is the
 * only credential used; the role always comes from `public.app_profiles`.
 */
export function createSupabaseClient(
  config: SupabaseConfig,
  createSupabaseClient: SupabaseClientFactory = defaultSupabaseClientFactory,
): SupabaseClient {
  return createSupabaseClient(config.url, config.publishableKey)
}
