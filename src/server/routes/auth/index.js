import { config } from '#/config/config.js'
import { POST_LOGIN_REDIRECT_COOKIE } from '#/server/common/helpers/auth/auth-redirect.js'
import { ENTRA_CALLBACK_PATH } from '#/server/common/helpers/auth/providers/entra-oidc-plugin.js'
import { isEntraIdConfigured } from '#/server/common/helpers/auth/providers/azure-entra-id.js'
import {
  regulatorLoginController,
  regulatorCallbackController,
  logoutController,
  loggedOutController
} from './controller.js'
import { dismissSessionNoticeController } from './session-notice/controller.js'
import { stubAuthRoutes } from './stub/index.js'

// RA-880: carries the confirmed return-to target (RA-403) from the login
// request to the callback. Entra ID returns with a cross-site POST, which the
// SameSite=Lax session cookie is not sent with, so this cookie is
// SameSite=None (and so Secure). It is encrypted and signed, short-lived, and
// the target is checked again before it is used.
const RETURN_TO_COOKIE_TTL_MS = 10 * 60 * 1000

export const authRoutes = {
  plugin: {
    name: 'auth-routes',
    async register(server) {
      server.state(POST_LOGIN_REDIRECT_COOKIE, {
        encoding: 'iron',
        password: config.get('session.cookie.password'),
        ttl: RETURN_TO_COOKIE_TTL_MS,
        path: '/',
        isSecure: true,
        isHttpOnly: true,
        isSameSite: 'None',
        ignoreErrors: true,
        clearInvalid: true
      })

      const stubEnabled = config.get('auth.stubEnabled') || config.get('isTest')

      server.route({
        method: 'GET',
        path: '/auth/logout',
        options: { auth: false },
        handler: logoutController
      })

      server.route({
        method: 'GET',
        path: '/auth/logged-out',
        options: { auth: false },
        handler: loggedOutController
      })

      // RA-462: dismiss the concurrent-login notice. Auth required (it acts on
      // the caller's own session) and CSRF-protected like any other POST.
      server.route({
        method: 'POST',
        path: '/auth/session-notice/dismiss',
        handler: dismissSessionNoticeController
      })

      if (stubEnabled) {
        server.route({
          method: 'GET',
          path: '/auth/regulator/login',
          options: { auth: false },
          handler: (request, h) => {
            const rt = request.query.rt
            return h.redirect(
              `/auth/stub/login${rt ? `?rt=${encodeURIComponent(rt)}` : ''}`
            )
          }
        })

        // Hybrid mode (RA-537): alongside the stub login, offer Entra ID
        // sign-in — the real service on dev, the Entra ID stub on
        // test/perf-test — whenever it is configured.
        if (isEntraIdConfigured(config)) {
          server.route([
            {
              method: 'GET',
              path: '/auth/regulator/entra-id',
              options: { auth: false },
              handler: regulatorLoginController
            },
            {
              method: 'POST',
              path: ENTRA_CALLBACK_PATH,
              options: { auth: false },
              handler: regulatorCallbackController
            }
          ])
        }

        await server.register([stubAuthRoutes])
        return
      }

      server.route([
        {
          method: 'GET',
          path: '/auth/regulator/login',
          options: { auth: false },
          handler: regulatorLoginController
        },
        {
          method: 'POST',
          path: ENTRA_CALLBACK_PATH,
          options: { auth: false },
          handler: regulatorCallbackController
        }
      ])
    }
  }
}
