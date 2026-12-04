import Boom from '@hapi/boom'

import { config } from '#/config/config.js'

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

/**
 * The 'yar-session' auth scheme's authenticate step, shared by auth-plugin.js
 * and the non-test branch of stub-auth-plugin.js so the two can't drift.
 * Reads the signed-in user from the server-side yar session (populated by the
 * OAuth callback or the stub login chooser). An idle session is reset and
 * gets a 401, which redirectToLogin turns into a redirect to login that
 * remembers the page asked for.
 */
export function yarSessionAuthenticate(request, h) {
  const user = request.yar.get('user')
  if (!user) {
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  if (isSessionIdle(request.yar, config.get('session.idleTimeoutMs'))) {
    request.yar.reset()
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }

  request.yar.set(LAST_ACTIVITY_KEY, Date.now())
  return h.authenticated({
    credentials: { ...user, scope: user.roles ?? [] }
  })
}
