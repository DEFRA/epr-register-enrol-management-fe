import path from 'node:path'
import hapi from '@hapi/hapi'
import Scooter from '@hapi/scooter'

import { router } from './plugins/router.js'
import { config } from '#/config/config.js'
import { pulse } from './plugins/pulse.js'
import { catchAll } from './common/helpers/errors.js'
import { noStoreAuthenticatedResponses } from './common/helpers/no-store-cache.js'
import { nunjucksConfig } from '#/config/nunjucks/nunjucks.js'
import {
  setupProxyEnv,
  installProxyDispatcher
} from './common/helpers/proxy/setup-proxy.js'
import { requestTracing } from './plugins/request-tracing.js'
import { requestLogger } from './plugins/request-logger.js'
import { sessionCache } from './plugins/session-cache.js'
import { getCacheEngine } from './common/helpers/session-cache/cache-engine.js'
import { concurrentLoginPlugin } from './common/helpers/auth/concurrent-login.js'
import { secureContext } from '@defra/hapi-secure-context'
import { contentSecurityPolicy } from './plugins/content-security-policy.js'
import { csrfProtection } from './plugins/csrf.js'
import { metrics } from '@defra/cdp-metrics'
import { selectAuthPlugin } from './plugins/select-auth-plugin.js'
import { basicAuthPlugin } from './common/helpers/auth/basic-auth-plugin.js'
import { authRoutes } from './routes/auth/index.js'
import { createEntraOidcPlugin } from './common/helpers/auth/providers/entra-oidc-plugin.js'
import { isEntraIdConfigured } from './common/helpers/auth/providers/azure-entra-id.js'

export async function createServer() {
  // Wire HTTP_PROXY/HTTPS_PROXY env vars onto global-agent up front so
  // any legacy HTTP client constructed during plugin registration sees
  // them. The undici dispatcher is installed later — see below.
  setupProxyEnv()
  const server = hapi.server({
    host: config.get('host'),
    port: config.get('port'),
    routes: {
      validate: {
        options: {
          abortEarly: false
        }
      },
      files: {
        relativeTo: path.resolve(config.get('root'), '.public')
      },
      security: {
        hsts: {
          maxAge: 31536000,
          includeSubDomains: true,
          preload: false
        },
        xss: 'enabled',
        noSniff: true,
        xframe: true
      }
    },
    router: {
      stripTrailingSlash: true
    },
    cache: [
      {
        name: config.get('session.cache.name'),
        engine: getCacheEngine(config.get('session.cache.engine'))
      }
    ],
    state: {
      strictHeader: false
    }
  })
  const authToRegister = selectAuthPlugin()

  await server.register([
    requestLogger,
    requestTracing,
    metrics,
    secureContext,
    pulse,
    // authToRegister must register before sessionCache so redirectToLogin's
    // onPreResponse (which stashes the post-login redirect target, RA-403)
    // runs ahead of yar's own onPreResponse commit handler — hapi runs
    // onPreResponse extensions in registration order, and the stash is only
    // persisted if it lands before yar flushes the session. request.yar is
    // still available during authentication despite this ordering: yar's
    // decoration of `request` happens at plugin-registration time
    // (order-independent), and its onPreAuth initializer completes before
    // hapi enters the authentication phase, regardless of which plugin
    // registered first.
    authToRegister,
    sessionCache,
    // RA-462: concurrent-login notification. Needs the named session cache
    // (provisioned above) and the auth scheme registered; its onPostAuth runs
    // after authentication regardless of registration order.
    concurrentLoginPlugin,
    basicAuthPlugin,
    nunjucksConfig,
    Scooter,
    contentSecurityPolicy,
    csrfProtection,
    // RA-880: Entra ID sign-in (form_post). Only when Entra ID is configured:
    // stub-only environments have no discovery document to read.
    ...(isEntraIdConfigured(config) ? [createEntraOidcPlugin()] : []),
    authRoutes,
    router // Register all the controllers/routes defined in src/server/router.js
  ])

  // ORDERING INVARIANT: install the undici proxy dispatcher only AFTER
  // `@defra/hapi-secure-context` has registered (above) so the CDP CA
  // bundle is loaded into Node's trust store before any outbound TLS
  // handshake occurs. Reversing this would break HTTPS to CDP-internal
  // hosts (e.g. the backend API) when running in deployed environments.
  installProxyDispatcher()

  server.ext('onPreResponse', catchAll)

  // RA-306 (AC03). Must come after catchAll so the no-store headers land
  // on the final response, including the GDS error page catchAll renders
  // in place of a Boom error.
  server.ext('onPreResponse', noStoreAuthenticatedResponses)

  return server
}
