import { describe, expect, test, vi } from 'vitest'

import { stubLoginPostController } from './controller.js'

function makeRequest(session) {
  const yar = {
    id: 'session-1',
    _store: { ...session },
    get(k) {
      return this._store[k]
    },
    set(k, v) {
      this._store[k] = v
    },
    clear(k) {
      delete this._store[k]
    },
    reset() {
      this._store = {}
    }
  }
  return { request: { payload: {}, yar, server: {} }, yar }
}

describe('stubLoginPostController (RA-857)', () => {
  test('clears the re-authentication flag and the idle clock on sign-in', async () => {
    const { request, yar } = makeRequest({
      reauthRequiredAt: Date.now(),
      lastActivityAt: Date.now() - 60000
    })
    const h = { redirect: vi.fn((to) => ({ redirected: to })) }

    const result = await stubLoginPostController(request, h)

    expect(result.redirected).toBe('/work-items')
    expect(yar._store.user).toBeDefined()
    expect(yar._store.reauthRequiredAt).toBeUndefined()
    expect(yar._store.lastActivityAt).toBeUndefined()
  })
})
