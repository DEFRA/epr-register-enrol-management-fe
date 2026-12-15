import { hapiAuthOidcPlugin } from '@defra/hapi-auth-oidc'

import { config } from '#/config/config.js'
import { getEntraDiscoveryUrl } from '#/server/common/helpers/auth/providers/azure-entra-id.js'

export const ENTRA_CALLBACK_PATH = '/auth/regulator/callback'

const FORM_POST = 'form_post'

const entraResponseMode = (appConfig) =>
  appConfig.get('auth.azureEntraId.responseMode')

/** The HTTP method Entra ID uses to call the callback in the configured mode. */
export function entraCallbackMethod(appConfig = config) {
  return entraResponseMode(appConfig) === FORM_POST ? 'POST' : 'GET'
}

/**
 * Cookie security for the sign-in cookies. form_post comes back as a
 * cross-site POST, which only SameSite=None cookies travel on, and browsers
 * only accept SameSite=None with Secure. query comes back as a top-level GET,
 * which Lax cookies travel on, so it needs neither and works over plain http.
 */
export function signInCookieSecurity(appConfig = config) {
  return entraResponseMode(appConfig) === FORM_POST
    ? { isSecure: true, isSameSite: 'None' }
    : { isSecure: appConfig.get('session.cookie.secure'), isSameSite: 'Lax' }
}

// The sign-in cookies only have to live as long as one trip to Entra ID. The
// return-to cookie (auth-redirect.js) shares this, so it can never outlive the
// sign-in it belongs to.
export const SIGN_IN_COOKIE_TTL_MS = 10 * 60 * 1000

/**
 * RA-880: Entra ID sign-in through @defra/hapi-auth-oidc, which asks Entra ID
 * to return the authorisation code in a form_post body. The code used to come
 * back in the callback URL; it is long, and the CDP WAF blocks over-long
 * URLs with a 403.
 *
 * The plugin decorates the request with login() and callback() (used by the
 * auth controllers) and keeps its state, PKCE verifier and nonce in its own
 * encrypted cookie. That cookie is SameSite=None so the browser sends it on
 * the cross-site POST back from Entra ID, which the SameSite=Lax session
 * cookie is not.
 */
export function createEntraOidcPlugin(appConfig = config) {
  const discoveryUri = getEntraDiscoveryUrl(appConfig)
  const clientSecret = appConfig.get('auth.azureEntraId.clientSecret')

  return {
    plugin: hapiAuthOidcPlugin,
    options: {
      oidc: {
        clientId: appConfig.get('auth.azureEntraId.clientId'),
        discoveryUri,
        // The Entra ID stub is served over plain http inside the compose
        // network and on test/perf-test; real Microsoft is always https.
        useHttp: discoveryUri.startsWith('http:'),
        authProvider: {
          type: 'client_secret',
          // The plugin's schema requires the (logger) parameter.
          getCredentials: async (_logger) => clientSecret
        },
        scope: 'openid profile email',
        loginCallbackUri: ENTRA_CALLBACK_PATH,
        responseMode: entraResponseMode(appConfig),
        externalBaseUrl: appConfig.get('auth.callbackBaseUrl')
      },
      cookieOptions: {
        password: appConfig.get('session.cookie.password'),
        ttl: SIGN_IN_COOKIE_TTL_MS,
        ...signInCookieSecurity(appConfig)
      }
    }
  }
}
