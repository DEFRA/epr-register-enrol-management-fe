import Boom from '@hapi/boom'

/**
 * The 'yar-session' auth scheme's authenticate step, shared by auth-plugin.js
 * and the non-test branch of stub-auth-plugin.js so the two can't drift.
 * Reads the signed-in user from the server-side yar session (populated by the
 * OAuth callback or the stub login chooser).
 */
export function yarSessionAuthenticate(request, h) {
  const user = request.yar.get('user')
  if (!user) {
    return h.unauthenticated(Boom.unauthorized(null, 'session'))
  }
  return h.authenticated({
    credentials: { ...user, scope: user.roles ?? [] }
  })
}
