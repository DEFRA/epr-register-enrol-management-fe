import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { config } from '#/config/config.js'
import {
  REAUTH_REQUIRED_KEY,
  isSessionIdle,
  isSessionPastMaxAge,
  touchLastActivity,
  yarSessionAuthenticate
} from './session-idle-timeout.js'

const TWENTY_MINUTES_MS = 20 * 60 * 1000
const NOW = new Date('2026-12-03T10:00:00Z').getTime()

function fakeYar(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    get: (key) => store.get(key),
    set: vi.fn((key, value) => store.set(key, value)),
    reset: vi.fn(() => store.clear()),
    _store: store
  }
}

function mockH() {
  return {
    unauthenticated: vi.fn((err) => ({ unauthenticated: err })),
    authenticated: vi.fn((data) => ({ authenticated: data }))
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('isSessionIdle', () => {
  test('treats a session with no recorded activity as fresh', () => {
    expect(isSessionIdle(fakeYar(), TWENTY_MINUTES_MS)).toBe(false)
  })

  test('is not idle within the window', () => {
    const yar = fakeYar({ lastActivityAt: NOW - TWENTY_MINUTES_MS + 1 })
    expect(isSessionIdle(yar, TWENTY_MINUTES_MS)).toBe(false)
  })

  test('is idle exactly at the boundary', () => {
    const yar = fakeYar({ lastActivityAt: NOW - TWENTY_MINUTES_MS })
    expect(isSessionIdle(yar, TWENTY_MINUTES_MS)).toBe(true)
  })

  test('is idle past the boundary', () => {
    const yar = fakeYar({ lastActivityAt: NOW - TWENTY_MINUTES_MS - 60000 })
    expect(isSessionIdle(yar, TWENTY_MINUTES_MS)).toBe(true)
  })
})

describe('touchLastActivity', () => {
  test('stamps lastActivityAt with the current time', () => {
    const yar = fakeYar()
    touchLastActivity(yar)
    expect(yar._store.get('lastActivityAt')).toBe(NOW)
  })
})

describe('yarSessionAuthenticate', () => {
  const user = { id: 'user-1', roles: ['standard'] }
  const idleTimeoutMs = config.get('session.idleTimeoutMs')

  test('rejects a request with no session user', () => {
    const yar = fakeYar()
    const h = mockH()
    yarSessionAuthenticate({ yar }, h)
    expect(h.unauthenticated).toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
    expect(yar.reset).not.toHaveBeenCalled()
  })

  test('authenticates a fresh session and starts the idle clock', () => {
    const yar = fakeYar({ user })
    const h = mockH()
    yarSessionAuthenticate({ yar }, h)
    expect(h.authenticated).toHaveBeenCalledWith({
      credentials: { ...user, scope: ['standard'] }
    })
    expect(yar._store.get('lastActivityAt')).toBe(NOW)
  })

  test('authenticates an active session and refreshes its activity time', () => {
    const yar = fakeYar({ user, lastActivityAt: NOW - idleTimeoutMs + 1 })
    const h = mockH()
    yarSessionAuthenticate({ yar }, h)
    expect(h.authenticated).toHaveBeenCalled()
    expect(yar._store.get('lastActivityAt')).toBe(NOW)
  })

  test('defaults scope to an empty array when the user has no roles', () => {
    const yar = fakeYar({ user: { id: 'user-2' } })
    const h = mockH()
    yarSessionAuthenticate({ yar }, h)
    expect(h.authenticated.mock.calls[0][0].credentials.scope).toEqual([])
  })

  test('drops an idle session, flags re-authentication and returns 401', () => {
    const yar = fakeYar({
      user,
      idToken: 'old-token',
      lastActivityAt: NOW - idleTimeoutMs
    })
    const h = mockH()
    yarSessionAuthenticate({ yar }, h)

    expect(yar.reset).toHaveBeenCalled()
    expect(h.authenticated).not.toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
    expect(Object.fromEntries(yar._store)).toEqual({
      [REAUTH_REQUIRED_KEY]: NOW
    })
  })
})

// RA-857: a fixed maximum, measured from sign-in, however active the session.
describe('isSessionPastMaxAge', () => {
  const FOUR_HOURS_MS = 4 * 60 * 60 * 1000

  test('has no maximum without a recorded sign-in time', () => {
    expect(isSessionPastMaxAge(fakeYar(), FOUR_HOURS_MS)).toBe(false)
  })

  test('is within the maximum just before it', () => {
    const yar = fakeYar({ loginAt: NOW - FOUR_HOURS_MS + 1 })
    expect(isSessionPastMaxAge(yar, FOUR_HOURS_MS)).toBe(false)
  })

  test('is past the maximum exactly at it', () => {
    const yar = fakeYar({ loginAt: NOW - FOUR_HOURS_MS })
    expect(isSessionPastMaxAge(yar, FOUR_HOURS_MS)).toBe(true)
  })
})

describe('yarSessionAuthenticate maximum session age (RA-857)', () => {
  const user = { id: 'user-1', roles: ['standard'] }
  const maxAgeMs = config.get('session.cache.ttl')

  test('ends an active session that signed in the maximum age ago, without flagging re-authentication', () => {
    const yar = fakeYar({
      user,
      loginAt: NOW - maxAgeMs,
      lastActivityAt: NOW - 60000
    })
    const h = mockH()

    yarSessionAuthenticate({ yar }, h)

    expect(yar.reset).toHaveBeenCalled()
    expect(h.authenticated).not.toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
    expect(Object.fromEntries(yar._store)).toEqual({})
  })

  test('keeps an active session inside the maximum age', () => {
    const yar = fakeYar({
      user,
      loginAt: NOW - maxAgeMs + 60000,
      lastActivityAt: NOW - 60000
    })
    const h = mockH()

    yarSessionAuthenticate({ yar }, h)

    expect(h.authenticated).toHaveBeenCalled()
    expect(yar.reset).not.toHaveBeenCalled()
  })
})
