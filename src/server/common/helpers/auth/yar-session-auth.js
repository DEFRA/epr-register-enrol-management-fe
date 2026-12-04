import Boom from '@hapi/boom'

import { config } from '#/config/config.js'
import { clearLogin, LOGIN_AT_KEY } from './concurrent-login.js'

const LAST_ACTIVITY_KEY = 'lastActivityAt'

// RA-857: a session ends after session.idleTimeoutMs (20 minutes by default)
// without an authenticated request, as in the operator frontend (RA-461). A
// session with no recorded activity, such as the first request after sign-in,
// counts as fresh.
export function isSessionIdle(yar, idleTimeoutMs) {
  const lastActivityAt = yar.get(LAST_ACTIVITY_KEY)
  if (!lastActivityAt) {
    return false
  }
  return Date.now() - lastActivityAt >= idleTimeoutMs
}

// RA-857: a session also ends session.cache.ttl (4 hours) after sign-in,
// however active it is. Recording each request's time re-saves the session,
// which renews the cookie and cache TTLs, so without this an active session
// would never end. Measured from loginAt, which markLoginAndNotifyPrevious
// (RA-462) stamps on every sign-in, real and stub. A session with no loginAt
// has no maximum.
export function isSessionPastMaxAge(yar, maxAgeMs) {
  const loginAt = yar.get(LOGIN_AT_KEY)
  if (!loginAt) {
    return false
  }
  return Date.now() - loginAt >= maxAgeMs
}

/**
 * The 'yar-session' auth scheme's authenticate step, shared by auth-plugin.js
 * and the non-test branch of stub-auth-plugin.js so the two can't drift.
 * Reads the signed-in user from the server-side yar session (populated by the
 * OAuth callback or the stub login chooser). A session that is idle, or past
 * its maximum age, is reset and gets a 401, which redirectToLogin turns into a
 * redirect to login that remembers the page asked for. Its RA-462 registry
 * entry is dropped first, so the next sign-in doesn't report the ended session
 * as one on another device.
 */
export async function yarSessionAuthenticate(request, h) {
  const user = request.yar.get('user')
  if (!user) {
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  if (
    isSessionIdle(request.yar, config.get('session.idleTimeoutMs')) ||
    isSessionPastMaxAge(request.yar, config.get('session.cache.ttl'))
  ) {
    await clearLogin(request, user.id)
    request.yar.reset()
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  request.yar.set(LAST_ACTIVITY_KEY, Date.now())
  return h.authenticated({
    credentials: { ...user, scope: user.roles ?? [] }
  })
}
