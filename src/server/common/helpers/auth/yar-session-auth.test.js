import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { config } from '#/config/config.js'
import {
  isSessionIdle,
  isSessionPastMaxAge,
  yarSessionAuthenticate
} from './yar-session-auth.js'

const NOW = new Date('2026-12-04T10:00:00Z').getTime()
const IDLE_TIMEOUT_MS = config.get('session.idleTimeoutMs')

function fakeYar(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    get: (key) => store.get(key),
    set: vi.fn((key, value) => store.set(key, value)),
    reset: vi.fn(() => store.clear()),
    store
  }
}

function mockH() {
  return {
    unauthenticated: vi.fn((err) => ({ unauthenticated: err })),
    authenticated: vi.fn((data) => ({ authenticated: data }))
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('isSessionIdle', () => {
  test('treats a session with no recorded activity as fresh', async () => {
    expect(isSessionIdle(fakeYar(), IDLE_TIMEOUT_MS)).toBe(false)
  })

  test('is not idle just inside the timeout', async () => {
    const yar = fakeYar({ lastActivityAt: NOW - IDLE_TIMEOUT_MS + 1 })
    expect(isSessionIdle(yar, IDLE_TIMEOUT_MS)).toBe(false)
  })

  test('is idle exactly at the timeout', async () => {
    const yar = fakeYar({ lastActivityAt: NOW - IDLE_TIMEOUT_MS })
    expect(isSessionIdle(yar, IDLE_TIMEOUT_MS)).toBe(true)
  })
})

describe('yarSessionAuthenticate', () => {
  const user = { id: 'user-1', roles: ['standard'] }

  test('rejects a request with no user in the session', async () => {
    const h = mockH()

    await yarSessionAuthenticate({ yar: fakeYar() }, h)

    expect(h.authenticated).not.toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
  })

  test('authenticates the session user, scoped by their roles, and records the request time', async () => {
    const yar = fakeYar({ user })
    const h = mockH()

    await yarSessionAuthenticate({ yar }, h)

    expect(h.authenticated).toHaveBeenCalledWith({
      credentials: { ...user, scope: ['standard'] }
    })
    expect(yar.store.get('lastActivityAt')).toBe(NOW)
  })

  test('scopes a user with no roles to nothing', async () => {
    const h = mockH()

    await yarSessionAuthenticate(
      { yar: fakeYar({ user: { id: 'user-2' } }) },
      h
    )

    expect(h.authenticated.mock.calls[0][0].credentials.scope).toEqual([])
  })

  test('keeps a session used within the idle timeout', async () => {
    const yar = fakeYar({ user, lastActivityAt: NOW - IDLE_TIMEOUT_MS + 1 })
    const h = mockH()

    await yarSessionAuthenticate({ yar }, h)

    expect(h.authenticated).toHaveBeenCalled()
    expect(yar.reset).not.toHaveBeenCalled()
  })

  test('ends a session idle for the timeout and returns 401', async () => {
    const yar = fakeYar({ user, lastActivityAt: NOW - IDLE_TIMEOUT_MS })
    const h = mockH()

    await yarSessionAuthenticate({ yar }, h)

    expect(yar.reset).toHaveBeenCalled()
    expect(yar.store.size).toBe(0)
    expect(h.authenticated).not.toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
  })
})

// RA-857 / RA-462: an idle timeout must not leave the registry pointing at the
// dropped session, or the next sign-in reports it as "another device".
describe('yarSessionAuthenticate and the concurrent-login registry', () => {
  function registryWith(entry) {
    const store = new Map(entry ? [['user-1', entry]] : [])
    return {
      get: vi.fn(async (key) => store.get(key)),
      drop: vi.fn(async (key) => store.delete(key)),
      store
    }
  }

  test("drops the idle session's registry entry before resetting it", async () => {
    const registry = registryWith({ lastLoginSessionId: 'session-old' })
    const yar = fakeYar({
      user: { id: 'user-1' },
      lastActivityAt: NOW - IDLE_TIMEOUT_MS
    })
    yar.id = 'session-old'
    const request = {
      yar,
      server: { app: { activeSessionRegistry: registry } }
    }

    await yarSessionAuthenticate(request, mockH())

    expect(registry.drop).toHaveBeenCalledWith('user-1')
    expect(registry.store.has('user-1')).toBe(false)
    expect(yar.reset).toHaveBeenCalled()
  })

  test('leaves an entry that belongs to another, newer session', async () => {
    const registry = registryWith({ lastLoginSessionId: 'session-newer' })
    const yar = fakeYar({
      user: { id: 'user-1' },
      lastActivityAt: NOW - IDLE_TIMEOUT_MS
    })
    yar.id = 'session-old'
    const request = {
      yar,
      server: { app: { activeSessionRegistry: registry } }
    }

    await yarSessionAuthenticate(request, mockH())

    expect(registry.drop).not.toHaveBeenCalled()
  })
})

// RA-857: a fixed maximum from sign-in, however active the session.
describe('isSessionPastMaxAge', () => {
  const MAX_AGE_MS = config.get('session.cache.ttl')

  test('has no maximum without a recorded sign-in time', () => {
    expect(isSessionPastMaxAge(fakeYar(), MAX_AGE_MS)).toBe(false)
  })

  test('is within the maximum just before it', () => {
    const yar = fakeYar({ loginAt: NOW - MAX_AGE_MS + 1 })
    expect(isSessionPastMaxAge(yar, MAX_AGE_MS)).toBe(false)
  })

  test('is past the maximum exactly at it', () => {
    const yar = fakeYar({ loginAt: NOW - MAX_AGE_MS })
    expect(isSessionPastMaxAge(yar, MAX_AGE_MS)).toBe(true)
  })
})

describe('yarSessionAuthenticate maximum session age', () => {
  const user = { id: 'user-1', roles: ['standard'] }
  const MAX_AGE_MS = config.get('session.cache.ttl')

  test('ends an active session the maximum age after sign-in', async () => {
    const yar = fakeYar({
      user,
      loginAt: NOW - MAX_AGE_MS,
      lastActivityAt: NOW - 60000
    })
    const h = mockH()

    await yarSessionAuthenticate({ yar }, h)

    expect(yar.reset).toHaveBeenCalled()
    expect(h.authenticated).not.toHaveBeenCalled()
    expect(h.unauthenticated.mock.calls[0][0].output.statusCode).toBe(401)
  })

  test('keeps an active session inside the maximum age', async () => {
    const yar = fakeYar({
      user,
      loginAt: NOW - MAX_AGE_MS + 60000,
      lastActivityAt: NOW - 60000
    })
    const h = mockH()

    await yarSessionAuthenticate({ yar }, h)

    expect(h.authenticated).toHaveBeenCalled()
    expect(yar.reset).not.toHaveBeenCalled()
  })
})
