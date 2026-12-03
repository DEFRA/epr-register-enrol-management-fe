import yar from '@hapi/yar'

import { config } from '#/config/config.js'

const sessionConfig = config.get('session')

/**
 * maxCookieSize: 0 keeps every session in the server-side cache, with only
 * its id in the cookie. Without it yar puts a small session in the cookie
 * itself, such as the one left after an idle timeout, which holds only
 * reauthRequiredAt (RA-857). Matches the operator frontend and Admin.
 */
export const sessionCache = {
  plugin: yar,
  options: {
    name: sessionConfig.cache.name,
    maxCookieSize: 0,
    cache: {
      cache: sessionConfig.cache.name,
      expiresIn: sessionConfig.cache.ttl
    },
    storeBlank: false,
    errorOnCacheNotReady: true,
    cookieOptions: {
      password: sessionConfig.cookie.password,
      ttl: sessionConfig.cookie.ttl,
      isSecure: config.get('session.cookie.secure'),
      isHttpOnly: true,
      // Lax is required because the regulator OAuth callback is a
      // cross-site 302 from Microsoft and the session cookie must be
      // sent on that top-level navigation.
      isSameSite: 'Lax',
      clearInvalid: true
    }
  }
}
