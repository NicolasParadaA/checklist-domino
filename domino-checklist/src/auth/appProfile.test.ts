import { describe, expect, it } from 'vitest'
import { parseProfileRow } from './appProfile'

describe('parseProfileRow', () => {
  it('resolves the allowed roles of the signed-in user', () => {
    expect(parseProfileRow({ user_id: 'user-a', role: 'admin' }, 'user-a')).toEqual({
      status: 'resolved',
      role: 'admin',
    })
    expect(parseProfileRow({ user_id: 'user-a', role: 'worker' }, 'user-a')).toEqual({
      status: 'resolved',
      role: 'worker',
    })
  })

  it('denies a missing profile row', () => {
    expect(parseProfileRow(null, 'user-a')).toEqual({ status: 'missing' })
    expect(parseProfileRow(undefined, 'user-a')).toEqual({ status: 'missing' })
  })

  it('denies an unknown or malformed role', () => {
    for (const role of ['owner', 'Admin', '', ' admin ', null, 7, undefined, true]) {
      expect(parseProfileRow({ user_id: 'user-a', role }, 'user-a')).toEqual({
        status: 'invalid-role',
      })
    }
  })

  it('denies a role row that belongs to another user', () => {
    expect(parseProfileRow({ user_id: 'user-b', role: 'admin' }, 'user-a')).toEqual({
      status: 'error',
    })
    expect(parseProfileRow({ role: 'admin' }, 'user-a')).toEqual({ status: 'error' })
  })
})
