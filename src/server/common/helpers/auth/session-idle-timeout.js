import Boom from '@hapi/boom'

import { config } from '#/config/config.js'
import { LOGIN_AT_KEY } from './concurrent-login.js'

const LAST_ACTIVITY_KEY = 'lastActivityAt'

// RA-857: set in the fresh session when an idle session is dropped. The
// login controller reads it to send prompt=login; a successful sign-in
// resets the session, which clears it. Server-side only, never carried in
// a URL.
export const REAUTH_REQUIRED_KEY = 'reauthRequiredAt'

// No prior activity recorded (e.g. the first authenticated request right
// after login) is treated as fresh, not idle - touchLastActivity stamps it
// on that same request so later requests have something to compare.
export function isSessionIdle(yar, idleTimeoutMs) {
  const lastActivityAt = yar.get(LAST_ACTIVITY_KEY)
  if (!lastActivityAt) {
    return false
  }
  return Date.now() - lastActivityAt >= idleTimeoutMs
}

// RA-857: a session also ends session.cache.ttl (4 hours) after sign-in,
// however active it is. Every request re-saves the session, which renews the
// cookie and cache TTLs, so without this an active session never expires.
// Measured from loginAt, which markLoginAndNotifyPrevious (RA-462) stamps on
// every sign-in, real and stub. A session with no loginAt has no maximum.
export function isSessionPastMaxAge(yar, maxAgeMs) {
  const loginAt = yar.get(LOGIN_AT_KEY)
  if (!loginAt) {
    return false
  }
  return Date.now() - loginAt >= maxAgeMs
}

export function touchLastActivity(yar) {
  yar.set(LAST_ACTIVITY_KEY, Date.now())
}

// RA-857: shared by auth-plugin.js and the yar-session branch of
// stub-auth-plugin.js so the idle check can't drift between them. A 401
// here goes through redirectToLogin, which sends the caller to login and
// remembers the page they asked for.
export function yarSessionAuthenticate(request, h) {
  const user = request.yar.get('user')
  if (!user) {
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  if (isSessionIdle(request.yar, config.get('session.idleTimeoutMs'))) {
    request.yar.reset()
    request.yar.set(REAUTH_REQUIRED_KEY, Date.now())
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  if (isSessionPastMaxAge(request.yar, config.get('session.cache.ttl'))) {
    request.yar.reset()
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  touchLastActivity(request.yar)

  return h.authenticated({
    credentials: { ...user, scope: user.roles ?? [] }
  })
}
