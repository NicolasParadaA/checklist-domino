import { describe, expect, it } from 'vitest'
import { APP_ROLE_LABELS, isAppRole } from './appRole'

describe('app roles', () => {
  it('uses the v1 product labels for the two allowed roles', () => {
    expect(APP_ROLE_LABELS).toEqual({ admin: 'Administrador', worker: 'Trabajador' })
  })

  it('recognizes only the two allowed roles', () => {
    expect(isAppRole('admin')).toBe(true)
    expect(isAppRole('worker')).toBe(true)
    for (const value of ['owner', 'Admin', ' admin ', '', null, undefined, 1, {}]) {
      expect(isAppRole(value)).toBe(false)
    }
  })
})
