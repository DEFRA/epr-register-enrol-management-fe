import { redirectToLogin } from './auth-redirect.js'
import { yarSessionAuthenticate } from './session-idle-timeout.js'

/**
 * Production auth plugin.
 *
 * Defines a custom 'yar-session' scheme that reads the authenticated user
 * from the server-side yar session (populated by the OAuth callback). The
 * scheme is set as the default so every route requires a valid session
 * unless it opts out with `auth: false`. RA-857: a session idle for
 * `session.idleTimeoutMs` is dropped (see session-idle-timeout.js).
 */
export const authPlugin = {
  plugin: {
    name: 'auth',
    async register(server) {
      server.auth.scheme('yar-session', () => ({
        authenticate: yarSessionAuthenticate
      }))

      server.auth.strategy('session', 'yar-session')
      server.auth.default('session')

      server.ext('onPreResponse', redirectToLogin)
    }
  }
}
