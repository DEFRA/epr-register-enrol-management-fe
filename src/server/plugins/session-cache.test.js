import { sessionCache } from './session-cache.js'

describe('sessionCache cookieOptions', () => {
  test('pins isHttpOnly true', () => {
    expect(sessionCache.options.cookieOptions.isHttpOnly).toBe(true)
  })

  test("pins isSameSite to 'Lax' (required for OAuth cross-site callback)", () => {
    expect(sessionCache.options.cookieOptions.isSameSite).toBe('Lax')
  })

  test('keeps clearInvalid true', () => {
    expect(sessionCache.options.cookieOptions.clearInvalid).toBe(true)
  })
})

// RA-857: the session left after an idle timeout holds only reauthRequiredAt;
// it must stay server-side like every other session, not in the cookie.
describe('sessionCache storage', () => {
  test('keeps every session server-side (maxCookieSize 0)', () => {
    expect(sessionCache.options.maxCookieSize).toBe(0)
  })
})
