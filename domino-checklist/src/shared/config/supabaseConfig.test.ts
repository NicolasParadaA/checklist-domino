import { describe, expect, it } from 'vitest'
import { readSupabaseConfig } from './supabaseConfig'

const validEnv = {
  VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo',
}

describe('readSupabaseConfig', () => {
  it('accepts an HTTPS origin and a publishable key', () => {
    expect(readSupabaseConfig(validEnv)).toEqual({
      status: 'configured',
      config: {
        url: 'https://demo-project.supabase.co',
        publishableKey: 'sb_publishable_demo',
      },
    })
  })

  it('trims surrounding whitespace before returning the configuration', () => {
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: '  https://demo-project.supabase.co  ',
        VITE_SUPABASE_PUBLISHABLE_KEY: '  sb_publishable_demo  ',
      }),
    ).toEqual({
      status: 'configured',
      config: {
        url: 'https://demo-project.supabase.co',
        publishableKey: 'sb_publishable_demo',
      },
    })
  })

  it('reports a missing URL before initializing anything', () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo' }),
    ).toEqual({ status: 'unconfigured', problem: 'missing-url' })
    expect(readSupabaseConfig({ ...validEnv, VITE_SUPABASE_URL: '   ' })).toEqual({
      status: 'unconfigured',
      problem: 'missing-url',
    })
    expect(readSupabaseConfig({ ...validEnv, VITE_SUPABASE_URL: 42 })).toEqual({
      status: 'unconfigured',
      problem: 'missing-url',
    })
  })

  it('rejects URLs that are not plain HTTPS origins', () => {
    for (const url of [
      'http://demo-project.supabase.co',
      'javascript:alert(1)',
      'demo-project.supabase.co',
      'https://',
      'https://demo project.supabase.co',
    ]) {
      expect(readSupabaseConfig({ ...validEnv, VITE_SUPABASE_URL: url })).toEqual({
        status: 'unconfigured',
        problem: 'invalid-url',
      })
    }
  })

  it('reports a missing publishable key', () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: validEnv.VITE_SUPABASE_URL })).toEqual({
      status: 'unconfigured',
      problem: 'missing-publishable-key',
    })
    expect(readSupabaseConfig({ ...validEnv, VITE_SUPABASE_PUBLISHABLE_KEY: '  ' })).toEqual({
      status: 'unconfigured',
      problem: 'missing-publishable-key',
    })
  })

  it('rejects keys without the publishable prefix', () => {
    for (const key of [
      'anon',
      'sb_secret_demo',
      'SB_PUBLISHABLE_demo',
      'sb_publishable_',
      'sb_publishable',
    ]) {
      expect(readSupabaseConfig({ ...validEnv, VITE_SUPABASE_PUBLISHABLE_KEY: key })).toEqual({
        status: 'unconfigured',
        problem: 'invalid-publishable-key',
      })
    }
  })
})
