import Boom from '@hapi/boom'
import { fetch as undiciFetch } from 'undici'

import { config } from '#/config/config.js'
import { resolveAzureEntraIdProvider } from '#/server/common/helpers/auth/providers/azure-entra-id.js'
import {
  ROLE_STANDARD,
  ROLE_SUPPORT_READONLY
} from '#/server/common/helpers/auth/auth-scopes.js'
import {
  POST_LOGIN_REDIRECT_COOKIE,
  confirmPostLoginRedirect,
  popPostLoginRedirect,
  readPostLoginRedirect
} from '#/server/common/helpers/auth/auth-redirect.js'
import {
  removeAssignableUser,
  upsertAssignableUser
} from '#/server/common/helpers/auth/assignable-users-store.js'
import {
  markLoginAndNotifyPrevious,
  clearLogin
} from '#/server/common/helpers/auth/concurrent-login.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'

const LOGIN_PATH = '/auth/regulator/login'
const LOGOUT_PATH = '/auth/logout'
const LOGGED_OUT_PATH = '/auth/logged-out'

// RA-880: the return-to cookie belongs to one Entra sign-in. Whatever way that
// sign-in ends, it is cleared so a later login cannot pick it up.
const clearReturnTo = (response) => response.unstate(POST_LOGIN_REDIRECT_COOKIE)

function logWarn(request, msg, data) {
  // hapi-pino exposes request.logger; guard for tests that build a bare
  // request object without one.
  request.logger?.warn?.(data ?? {}, msg)
}

/**
 * RA-446: best-effort assignable-users directory write. A failure here must
 * never affect the auth outcome (login success/failure, access-denied
 * response) — it's only logged. Pulled out of regulatorCallback to keep
 * that function's cognitive complexity down; the two call sites cover the
 * "granted access" and "denied outright" paths respectively.
 */
async function syncAssignableUserDirectory(request, action) {
  try {
    await action()
  } catch (err) {
    logWarn(request, 'oauth callback: assignable-user directory sync failed', {
      err
    })
  }
}

/**
 * Build the auth controllers. Dependencies are injected so tests can swap
 * the OIDC plugin calls and the discovery lookup without monkey-patching
 * globals.
 */
export function createAuthControllers({
  fetchImpl = undiciFetch,
  // RA-880: sign-in is handed to @defra/hapi-auth-oidc, which decorates the
  // request with login() and callback(). It asks Entra ID to return the
  // authorisation code in a form_post body rather than in the callback URL
  // (the CDP WAF blocks over-long URLs with a 403), and owns state, PKCE,
  // the code exchange and id_token validation.
  oidcLogin = (request, h) => request.login(h),
  oidcCallback = (request, h) => request.callback(h),
  // RA-537: logout still needs the end-session endpoint from the Entra ID
  // discovery document (real Microsoft, or the Entra ID stub). Async, and
  // rejects when discovery fails.
  getProviderConfig = () => resolveAzureEntraIdProvider(config, { fetchImpl }),
  syncAssignableUser = upsertAssignableUser,
  desyncAssignableUser = removeAssignableUser
} = {}) {
  async function regulatorLogin(request, h) {
    confirmPostLoginRedirect(request)
    const returnTo = readPostLoginRedirect(request)

    let response
    try {
      response = await oidcLogin(request, h)
    } catch (err) {
      // Not a redirect back to LOGIN_PATH: with stub auth off that path
      // is this controller, so a redirect would loop while discovery is
      // down. A 502 renders the generic error page via errors.js catchAll,
      // which also logs the underlying error.
      throw Boom.boomify(err, { statusCode: statusCodes.badGateway })
    }

    // RA-880: Entra ID returns to the callback with a cross-site POST, and
    // the session cookie is SameSite=Lax so it is not sent with one. The
    // confirmed return-to target (RA-403) therefore travels in its own
    // cookie, and the callback reads it from there.
    return returnTo
      ? response.state(POST_LOGIN_REDIRECT_COOKIE, returnTo)
      : response.unstate(POST_LOGIN_REDIRECT_COOKIE)
  }

  async function regulatorCallback(request, h) {
    let credentials
    try {
      credentials = await oidcCallback(request, h)
    } catch (err) {
      // Missing or mismatched state, a failed code exchange, an id_token
      // that does not validate: the plugin throws for all of them and has
      // already logged why. Back to login, as before.
      logWarn(request, 'oauth callback: sign-in could not be completed', {
        err
      })
      return clearReturnTo(h.redirect(LOGIN_PATH))
    }

    const { claims, idToken } = credentials ?? {}
    if (!claims || !idToken) {
      logWarn(request, 'oauth callback: sign-in returned no id_token claims')
      return clearReturnTo(h.redirect(LOGIN_PATH))
    }

    // RA-323 / RA-335: a caseworker holds the regulator Entra ID app role;
    // a support user holds a separate read-only app role instead. There is
    // no per-user tiering within either group. App roles surface on the
    // id_token as a `roles` claim (an array) once assigned to the user in
    // the Enterprise Application; a caller with neither role is bounced
    // back to login rather than granted a degraded session.
    const regulatorRole = config.get('auth.azureEntraId.regulatorRoleValue')
    const supportUserRole = config.get('auth.azureEntraId.supportUserRoleValue')
    const claimRoles = Array.isArray(claims.roles) ? claims.roles : []

    let internalRole
    if (claimRoles.includes(regulatorRole)) {
      internalRole = ROLE_STANDARD
    } else if (claimRoles.includes(supportUserRole)) {
      internalRole = ROLE_SUPPORT_READONLY
    } else {
      logWarn(
        request,
        'oauth callback: caller missing required regulator or support user role',
        {
          regulatorRole,
          supportUserRole
        }
      )

      // RA-446: this is the normal shape of an offboarding/access-review
      // revocation (the app role is removed outright, not swapped for the
      // support-user role) — without this, a caller who loses access this
      // way would stay in the assignable-users directory for the full
      // inactivity window despite failing login on every subsequent
      // attempt.
      await syncAssignableUserDirectory(request, () =>
        desyncAssignableUser(claims.oid ?? claims.sub)
      )

      // RA-428: a caller with neither role must see an explicit
      // access-denied page rather than being silently bounced back to
      // login, which looked indistinguishable from a transient sign-in
      // failure.
      return clearReturnTo(
        h
          .view('error/index', {
            pageTitle: 'You do not have access to this service',
            heading: 'You do not have access to this service',
            message:
              'Your Microsoft Entra ID account is not set up with the regulator or support user role needed to use this service. Contact your administrator if you believe this is a mistake.'
          })
          .code(statusCodes.forbidden)
      )
    }

    const user = {
      id: claims.oid ?? claims.sub,
      email: claims.preferred_username ?? claims.email ?? null,
      name: claims.name ?? null,
      roles: [internalRole]
    }

    // RA-446: reuse the role check above to keep the real-Entra-ID
    // assignable-users directory in sync — upsert on every regulator-role
    // login (refreshes their inactivity TTL), remove otherwise (catches a
    // caseworker whose role was revoked but who kept using the app under
    // the support-user role, or via a token that no longer carries it).
    await syncAssignableUserDirectory(request, () =>
      internalRole === ROLE_STANDARD
        ? syncAssignableUser(user)
        : desyncAssignableUser(user.id)
    )

    const redirectTo = popPostLoginRedirect(
      request,
      internalRole,
      '/work-items',
      { allowCookie: true }
    )

    // Reset the session before storing the authenticated user to defeat
    // session-fixation: any pre-login session id (which an attacker might
    // know) is discarded, and a fresh session id is bound to the user.
    request.yar.reset()

    // Stored so it can be passed as id_token_hint at federated logout —
    // stub users (no real Entra ID id_token) simply won't have one, and
    // `logout` falls back to a local-only sign-out for them.
    request.yar.set('idToken', idToken)
    request.yar.set('user', user)
    // RA-462: stamp this session and, if the identity already had one, arm
    // the "you were already signed in elsewhere" note on this new session.
    await markLoginAndNotifyPrevious(request, user.id)
    return clearReturnTo(h.redirect(redirectTo))
  }

  async function logout(request, h) {
    const idToken = request.yar.get('idToken')
    const user = request.yar.get('user')

    // RA-462: drop this identity's registry entry so a later request from a
    // still-live parallel session doesn't raise a "new sign-in" alert about
    // a login that has since been signed out. Fire-and-forget — best-effort
    // cleanup that must not delay or perturb the redirect.
    if (user?.id) {
      clearLogin(request, user.id).catch(() => {})
    }

    // RA-306 (AC01/AC02): destroy the whole session rather than clearing
    // the `user` key alone. Anything else the session accumulated while
    // signed in (RA-299 work-items filters, in-flight OAuth state) must go
    // with it, and the session id itself is discarded so a copy of the
    // cookie is worthless afterwards. Mirrors the yar.reset() in the OAuth
    // callback above and in the stub login controller.
    request.yar.reset()

    if (!idToken) {
      // RA-449: land on an interstitial confirming the sign-out rather
      // than bouncing straight back to /auth/regulator/login, which for a
      // real Entra ID login re-triggered it immediately — with an active
      // Entra ID browser session that looked like signing out hadn't
      // worked at all. Stub users (no id_token) have no upstream session
      // to end, so they land here directly; a real Entra ID sign-out also
      // falls through here on Entra's redirect back to /auth/logout below,
      // since the id_token was already cleared by the reset() above.
      return h.redirect(LOGGED_OUT_PATH)
    }

    // End the upstream Entra ID session too — resetting only the local
    // session left the caller's Entra ID SSO session alive, so a later
    // sign-in would silently re-authenticate via SSO with no prompt.
    //
    // post_logout_redirect_uri must be /auth/logout, not /auth/logged-out —
    // that's the only URL registered in the Entra app registration's
    // allowed logout redirect list; anything else and Entra either errors
    // or silently drops the redirect. This still can't reproduce the
    // RA-449 bounce-back: /auth/logout is auth:false, and by the time
    // Entra redirects back here the local session (and its id_token) is
    // already gone, so this second pass falls straight into the !idToken
    // branch above and lands on the interstitial rather than looping back
    // to Entra again.
    //
    // RA-537: the end-session endpoint comes from the discovery document.
    // If discovery is unavailable the local session is already gone, so
    // fall back to the local-only sign-out rather than erroring.
    let provider
    try {
      provider = await getProviderConfig()
    } catch (err) {
      logWarn(request, 'logout: Entra ID discovery failed', { err })
      return h.redirect(LOGGED_OUT_PATH)
    }
    const params = new URLSearchParams({
      post_logout_redirect_uri: `${config.get('auth.callbackBaseUrl')}${LOGOUT_PATH}`
    })
    params.set('id_token_hint', idToken)

    return h.redirect(`${provider.logoutUrl}?${params}`)
  }

  return {
    regulatorLoginController: regulatorLogin,
    regulatorCallbackController: regulatorCallback,
    logoutController: logout
  }
}

// RA-449: takes no injected dependencies (unlike the controllers above), so
// it doesn't need to live inside the factory — a plain top-level export.
export function loggedOutController(_request, h) {
  return h.view('auth/logged-out', {
    pageTitle: 'You have been signed out',
    loginPath: LOGIN_PATH
  })
}

// Default instances used by the route plugin.
const defaults = createAuthControllers()
export const regulatorLoginController = defaults.regulatorLoginController
export const regulatorCallbackController = defaults.regulatorCallbackController
export const logoutController = defaults.logoutController
