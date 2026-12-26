import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseConfig } from '../config/supabaseConfig'
import { createSupabaseClient } from './supabaseClient'

const config: SupabaseConfig = {
  url: 'https://demo-project.supabase.co',
  publishableKey: 'sb_publishable_demo',
}

describe('createSupabaseClient', () => {
  it('passes the configured URL and publishable key to the Supabase client factory', () => {
    const client = {} as SupabaseClient
    const factory = vi.fn(() => client)

    expect(createSupabaseClient(config, factory)).toBe(client)
    expect(factory).toHaveBeenCalledExactlyOnceWith(config.url, config.publishableKey)
  })
})
