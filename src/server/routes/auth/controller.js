import { createHash, randomBytes as nodeRandomBytes } from 'node:crypto'
import Boom from '@hapi/boom'
import { fetch as undiciFetch } from 'undici'

import { config } from '#/config/config.js'
import { resolveAzureEntraIdProvider } from '#/server/common/helpers/auth/providers/azure-entra-id.js'
import { verifyAzureIdToken } from '#/server/common/helpers/auth/providers/azure-id-token.js'
import {
  ROLE_STANDARD,
  ROLE_SUPPORT_READONLY
} from '#/server/common/helpers/auth/auth-scopes.js'
import {
  confirmPostLoginRedirect,
  popPostLoginRedirect
} from '#/server/common/helpers/auth/auth-redirect.js'
import {
  removeAssignableUser,
  upsertAssignableUser
} from '#/server/common/helpers/auth/assignable-users-store.js'
import {
  markLoginAndNotifyPrevious,
  clearLogin
} from '#/server/common/helpers/auth/concurrent-login.js'
import { REAUTH_REQUIRED_KEY } from '#/server/common/helpers/auth/session-idle-timeout.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'

const LOGIN_PATH = '/auth/regulator/login'

// RA-857: leeway for Entra ID's clock running behind ours when comparing
// auth_time with reauthRequiredAt. A silent SSO re-sign-in carries an
// auth_time at least session.idleTimeoutMs old (20 minutes by default), so
// the leeway can't let one through while the idle timeout is longer than it.
const AUTH_TIME_CLOCK_SKEW_MS = 300000 // 5 minutes
const LOGOUT_PATH = '/auth/logout'
const LOGGED_OUT_PATH = '/auth/logged-out'

function base64url(buf) {
  return buf
    .toString('base64')
    .replace(/={1,2}$/, '')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
}

function defaultRandomToken(bytes = 32) {
  return base64url(nodeRandomBytes(bytes))
}

function pkceChallenge(verifier) {
  return base64url(createHash('sha256').update(verifier).digest())
}

function logWarn(request, msg, data) {
  // hapi-pino exposes request.logger; guard for tests that build a bare
  // request object without one.
  request.logger?.warn?.(data ?? {}, msg)
}

// RA-857: after an idle timeout the sign-in must be a fresh one. An ID token
// authenticated before the timeout means Entra ID ignored prompt=login, so
// refuse it with a page rather than a redirect to login, which would loop; the
// flag stays set. auth_time is an optional claim that each environment's app
// registration must add (Token configuration); until it does, the check logs
// a warning and lets the sign-in through. Returns the refusal, or null.
// https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference
function refuseStaleSignIn(request, h, claims, reauthRequiredAt) {
  if (!reauthRequiredAt) {
    return null
  }

  if (typeof claims.auth_time !== 'number') {
    logWarn(
      request,
      'oauth callback: re-authentication required but id_token has no auth_time; allowing sign-in'
    )
    return null
  }

  if (claims.auth_time * 1000 >= reauthRequiredAt - AUTH_TIME_CLOCK_SKEW_MS) {
    return null
  }

  logWarn(
    request,
    'oauth callback: id_token auth_time predates the idle timeout; refusing sign-in',
    { authTime: claims.auth_time, reauthRequiredAt }
  )
  return h
    .view('error/index', {
      pageTitle: 'You need to sign in again',
      heading: 'You need to sign in again',
      message:
        'You were signed out because you were inactive. Sign in again, entering your password when asked.'
    })
    .code(statusCodes.unauthorized)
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
 * fetch and the id_token verifier without monkey-patching globals.
 */
export function createAuthControllers({
  fetchImpl = undiciFetch,
  verifyIdToken = verifyAzureIdToken,
  randomToken = defaultRandomToken,
  // RA-537: resolves the client config plus the endpoints read from the
  // Entra ID discovery document (real Microsoft, or the Entra ID stub).
  // Async, and rejects when discovery fails.
  getProviderConfig = () => resolveAzureEntraIdProvider(config, { fetchImpl }),
  syncAssignableUser = upsertAssignableUser,
  desyncAssignableUser = removeAssignableUser
} = {}) {
  async function regulatorLogin(request, h) {
    confirmPostLoginRedirect(request)

    let provider
    try {
      provider = await getProviderConfig()
    } catch (err) {
      // Not a redirect back to LOGIN_PATH: with stub auth off that path
      // is this controller, so a redirect would loop while discovery is
      // down. A 502 renders the generic error page via errors.js catchAll,
      // which also logs the underlying error.
      throw Boom.boomify(err, { statusCode: statusCodes.badGateway })
    }
    const state = randomToken()
    const nonce = randomToken()
    const codeVerifier = randomToken(64)
    const codeChallenge = pkceChallenge(codeVerifier)

    request.yar.set('oauthState', state)
    request.yar.set('oauthNonce', nonce)
    request.yar.set('pkceVerifier', codeVerifier)

    // Ensure the OIDC scopes are present even if config is misconfigured.
    const scopeSet = new Set([
      'openid',
      'profile',
      'email',
      ...(provider.scopes ?? [])
    ])

    const params = new URLSearchParams({
      client_id: provider.clientId,
      response_type: 'code',
      redirect_uri: provider.callbackUrl,
      scope: [...scopeSet].join(' '),
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256'
    })

    // RA-857: after an idle timeout, make Entra ID ask for credentials
    // again rather than silently reusing its SSO session: prompt=login
    // "forces the user to enter their credentials on that request, negating
    // single-sign on". The callback checks auth_time as a backstop.
    // https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow
    if (request.yar.get(REAUTH_REQUIRED_KEY)) {
      params.set('prompt', 'login')
    }

    return h.redirect(`${provider.authUrl}?${params}`)
  }

  async function regulatorCallback(request, h) {
    const { code, state } = request.query
    const storedState = request.yar.get('oauthState')
    const storedNonce = request.yar.get('oauthNonce')
    const storedVerifier = request.yar.get('pkceVerifier')
    // RA-857: read before anything below resets the session.
    const reauthRequiredAt = request.yar.get(REAUTH_REQUIRED_KEY)

    if (!code || !state || state !== storedState) {
      logWarn(request, 'oauth callback: state mismatch or missing code', {
        hasCode: Boolean(code),
        hasState: Boolean(state),
        stateMatches: state === storedState
      })
      return h.redirect(LOGIN_PATH)
    }

    request.yar.clear('oauthState')
    request.yar.clear('oauthNonce')
    request.yar.clear('pkceVerifier')

    if (!storedNonce || !storedVerifier) {
      logWarn(
        request,
        'oauth callback: missing nonce or pkce verifier in session'
      )
      return h.redirect(LOGIN_PATH)
    }

    let provider
    try {
      provider = await getProviderConfig()
    } catch (err) {
      logWarn(request, 'oauth callback: Entra ID discovery failed', { err })
      return h.redirect(LOGIN_PATH)
    }

    let tokenJson
    try {
      const tokenResponse = await fetchImpl(provider.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: provider.clientId,
          client_secret: provider.clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: provider.callbackUrl,
          code_verifier: storedVerifier
        })
      })

      if (!tokenResponse.ok) {
        const body = await tokenResponse.text().catch(() => '')
        let azureError
        try {
          azureError = JSON.parse(body)?.error
        } catch {
          azureError = undefined
        }
        logWarn(request, 'oauth callback: token endpoint returned non-2xx', {
          status: tokenResponse.status,
          azureError
        })
        return h.redirect(LOGIN_PATH)
      }

      tokenJson = await tokenResponse.json()
    } catch (err) {
      logWarn(request, 'oauth callback: token endpoint request failed', {
        err
      })
      return h.redirect(LOGIN_PATH)
    }

    const idToken = tokenJson?.id_token
    if (!idToken) {
      logWarn(request, 'oauth callback: token response missing id_token')
      return h.redirect(LOGIN_PATH)
    }

    let claims
    try {
      // RA-537: `issuer` is the discovery document's own `issuer` value —
      // never the URL the document was fetched from (the Entra ID stub is
      // fetched over an internal URL but issues tokens under its external
      // one).
      claims = await verifyIdToken(idToken, {
        jwksUri: provider.jwksUri,
        issuer: provider.issuer,
        audience: provider.clientId,
        expectedNonce: storedNonce
      })
    } catch (err) {
      logWarn(request, 'oauth callback: id_token verification failed', {
        err
      })
      return h.redirect(LOGIN_PATH)
    }

    const staleSignIn = refuseStaleSignIn(request, h, claims, reauthRequiredAt)
    if (staleSignIn) {
      return staleSignIn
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
      return h
        .view('error/index', {
          pageTitle: 'You do not have access to this service',
          heading: 'You do not have access to this service',
          message:
            'Your Microsoft Entra ID account is not set up with the regulator or support user role needed to use this service. Contact your administrator if you believe this is a mistake.'
        })
        .code(statusCodes.forbidden)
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
      '/work-items'
    )

    // Reset the session before storing the authenticated user to defeat
    // session-fixation: any pre-login session id (which an attacker might
    // know) is discarded, and a fresh session id is bound to the user.
    // RA-857: this also clears reauthRequiredAt (so the next sign-in
    // doesn't send prompt=login) and lastActivityAt, so the idle clock
    // starts fresh from the first request after sign-in.
    request.yar.reset()

    // Stored so it can be passed as id_token_hint at federated logout —
    // stub users (no real Entra ID id_token) simply won't have one, and
    // `logout` falls back to a local-only sign-out for them.
    request.yar.set('idToken', idToken)
    request.yar.set('user', user)
    // RA-462: stamp this session and, if the identity already had one, arm
    // the "you were already signed in elsewhere" note on this new session.
    await markLoginAndNotifyPrevious(request, user.id)
    return h.redirect(redirectTo)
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
