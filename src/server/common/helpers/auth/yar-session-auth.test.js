import { describe, expect, test, vi } from 'vitest'

import { yarSessionAuthenticate } from './yar-session-auth.js'

function fakeYar(store = {}) {
  return { get: (key) => store[key] }
}

function mockH() {
  return {
    unauthenticated: vi.fn((err) => ({ unauthenticated: err })),
    authenticated: vi.fn((data) => ({ authenticated: data }))
  }
}

describe('yarSessionAuthenticate', () => {
  test('rejects a request with no user in the session', () => {
    const h = mockH()

    yarSessionAuthenticate({ yar: fakeYar() }, h)

    expect(h.authenticated).not.toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
  })

  test('authenticates the session user, scoped by their roles', () => {
    const user = { id: 'user-1', roles: ['standard'] }
    const h = mockH()

    yarSessionAuthenticate({ yar: fakeYar({ user }) }, h)

    expect(h.authenticated).toHaveBeenCalledWith({
      credentials: { ...user, scope: ['standard'] }
    })
  })

  test('scopes a user with no roles to nothing', () => {
    const h = mockH()

    yarSessionAuthenticate({ yar: fakeYar({ user: { id: 'user-2' } }) }, h)

    expect(h.authenticated.mock.calls[0][0].credentials.scope).toEqual([])
  })
})
