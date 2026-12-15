import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Boom from '@hapi/boom'

import { createAuthControllers, loggedOutController } from './controller.js'
import { config } from '#/config/config.js'
import { _clearEntraEndpointCache } from '#/server/common/helpers/auth/providers/azure-entra-id.js'

const REQUIRED_ROLE = config.get('auth.azureEntraId.regulatorRoleValue')
const SUPPORT_ROLE = config.get('auth.azureEntraId.supportUserRoleValue')

function makeRequest({ query = {}, session = {}, state = {} } = {}) {
  const order = []
  const yar = {
    _store: { ...session },
    get: vi.fn(function (k) {
      order.push(['get', k])
      return this._store[k]
    }),
    set: vi.fn(function (k, v) {
      order.push(['set', k])
      this._store[k] = v
    }),
    clear: vi.fn(function (k) {
      order.push(['clear', k])
      delete this._store[k]
    }),
    reset: vi.fn(function () {
      order.push(['reset'])
      this._store = {}
    })
  }
  const logger = { warn: vi.fn() }
  return { request: { query, yar, logger, state }, yar, logger, order }
}

// A redirect response as hapi builds it: state()/unstate() set and clear
// cookies on it and return the same response so calls chain.
function makeResponse(extra = {}) {
  const response = {
    states: {},
    unstated: [],
    ...extra
  }
  response.state = vi.fn((name, value) => {
    response.states[name] = value
    return response
  })
  response.unstate = vi.fn((name) => {
    response.unstated.push(name)
    return response
  })
  return response
}

const h = {
  redirect: vi.fn((target) => makeResponse({ redirected: target })),
  view: vi.fn((path, ctx) => {
    const sealed = makeResponse({
      viewPath: path,
      viewCtx: ctx,
      statusCode: undefined
    })
    sealed.code = (status) => {
      sealed.statusCode = status
      return sealed
    }
    return sealed
  })
}

const provider = {
  authUrl: 'https://login.example/authorize',
  tokenUrl: 'https://login.example/token',
  jwksUri: 'https://login.example/jwks',
  issuer: 'https://login.example/v2.0',
  logoutUrl: 'https://login.example/logout',
  scopes: ['openid', 'profile', 'email'],
  clientId: 'client-id',
  clientSecret: 'client-secret',
  callbackUrl: 'https://app.example/auth/regulator/callback'
}

beforeEach(() => {
  h.redirect.mockClear()
  h.view.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

function buildOk({
  oidcLogin = vi.fn(async () => makeResponse()),
  oidcCallback,
  syncAssignableUser = vi.fn(async () => {}),
  desyncAssignableUser = vi.fn(async () => {})
} = {}) {
  return createAuthControllers({
    oidcLogin,
    oidcCallback,
    getProviderConfig: () => provider,
    syncAssignableUser,
    desyncAssignableUser
  })
}

describe('regulatorLoginController', () => {
  test('hands the sign-in to the OIDC plugin and returns its redirect', async () => {
    const { request } = makeRequest()
    const response = makeResponse()
    const oidcLogin = vi.fn(async () => response)
    const { regulatorLoginController } = buildOk({ oidcLogin })

    const result = await regulatorLoginController(request, h)

    expect(oidcLogin).toHaveBeenCalledWith(request, h)
    expect(result).toBe(response)
  })

  test('responds 502 (generic error page) rather than redirecting back to itself when sign-in cannot start', async () => {
    const { request } = makeRequest()
    const oidcLogin = vi.fn(async () => {
      throw Boom.unauthorized('Entra ID OIDC discovery failed: 503')
    })
    const { regulatorLoginController } = buildOk({ oidcLogin })

    await expect(regulatorLoginController(request, h)).rejects.toMatchObject({
      isBoom: true,
      output: { statusCode: 502 }
    })
    expect(h.redirect).not.toHaveBeenCalled()
  })

  // RA-880: the callback is a cross-site POST, so the Lax session cookie is
  // not sent with it. The confirmed return-to target travels in its own
  // cookie instead.
  describe('return-to target (RA-403)', () => {
    const stash = { target: '/work-items/42', nonce: 'n1', role: 'standard' }

    test('carries the confirmed target to the callback in a cookie', async () => {
      const { request } = makeRequest({
        query: { rt: 'n1' },
        session: { postLoginRedirect: stash }
      })
      const response = makeResponse()
      const { regulatorLoginController } = buildOk({
        oidcLogin: vi.fn(async () => response)
      })

      await regulatorLoginController(request, h)

      expect(response.state).toHaveBeenCalledWith('postLoginRedirect', {
        target: '/work-items/42',
        role: 'standard'
      })
    })

    test('sets no cookie, and clears any old one, when there is nothing to return to', async () => {
      const { request } = makeRequest()
      const response = makeResponse()
      const { regulatorLoginController } = buildOk({
        oidcLogin: vi.fn(async () => response)
      })

      await regulatorLoginController(request, h)

      expect(response.state).not.toHaveBeenCalled()
      expect(response.unstate).toHaveBeenCalledWith('postLoginRedirect')
    })

    test('drops a stale target whose nonce does not match this sign-in', async () => {
      const { request } = makeRequest({
        query: { rt: 'someone-elses-nonce' },
        session: { postLoginRedirect: stash }
      })
      const response = makeResponse()
      const { regulatorLoginController } = buildOk({
        oidcLogin: vi.fn(async () => response)
      })

      await regulatorLoginController(request, h)

      expect(response.state).not.toHaveBeenCalled()
      expect(response.unstate).toHaveBeenCalledWith('postLoginRedirect')
    })
  })
})
describe('regulatorCallbackController', () => {
  const signedIn = (overrides = {}) =>
    vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: [REQUIRED_ROLE]
      },
      ...overrides
    }))

  test('redirects to login when the OIDC plugin cannot complete the callback', async () => {
    const { request, yar, logger } = makeRequest()
    const oidcCallback = vi.fn(async () => {
      throw Boom.unauthorized('Missing state in session; try logging in again')
    })
    const { regulatorCallbackController } = buildOk({ oidcCallback })

    const result = await regulatorCallbackController(request, h)

    expect(oidcCallback).toHaveBeenCalledWith(request, h)
    expect(result.redirected).toBe('/auth/regulator/login')
    expect(yar.set).not.toHaveBeenCalledWith('user', expect.anything())
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.anything() }),
      expect.stringContaining('sign-in could not be completed')
    )
  })

  test('redirects to login when the OIDC plugin returns no claims', async () => {
    const { request, yar } = makeRequest()
    const { regulatorCallbackController } = buildOk({
      oidcCallback: signedIn({ claims: undefined })
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.redirected).toBe('/auth/regulator/login')
    expect(yar.set).not.toHaveBeenCalledWith('user', expect.anything())
  })

  test('keeps the id_token so logout can end the Entra ID session', async () => {
    const { request, yar } = makeRequest()
    const { regulatorCallbackController } = buildOk({
      oidcCallback: signedIn({ idToken: 'the-id-token' })
    })

    await regulatorCallbackController(request, h)

    expect(yar.set).toHaveBeenCalledWith('idToken', 'the-id-token')
  })

  // RA-880 (review): a stale return-to cookie must not outlive the sign-in it
  // was made for, or a later stub login could replay it.
  describe('clears the return-to cookie when the sign-in does not complete', () => {
    test('the OIDC plugin cannot complete the callback', async () => {
      const { request } = makeRequest()
      const oidcCallback = vi.fn(async () => {
        throw Boom.unauthorized('Missing state in session')
      })
      const { regulatorCallbackController } = buildOk({ oidcCallback })

      const result = await regulatorCallbackController(request, h)

      expect(result.unstated).toContain('postLoginRedirect')
    })

    test('the OIDC plugin returns no claims', async () => {
      const { request } = makeRequest()
      const { regulatorCallbackController } = buildOk({
        oidcCallback: signedIn({ claims: undefined })
      })

      const result = await regulatorCallbackController(request, h)

      expect(result.unstated).toContain('postLoginRedirect')
    })

    test('the caller holds neither role, so gets the access-denied page', async () => {
      const { request } = makeRequest()
      const { regulatorCallbackController } = buildOk({
        oidcCallback: signedIn({
          claims: { oid: 'oid-1', roles: ['SomeOtherRole'] }
        })
      })

      const result = await regulatorCallbackController(request, h)

      expect(result.statusCode).toBe(403)
      expect(result.unstated).toContain('postLoginRedirect')
    })
  })

  // RA-880: the session cookie is not sent on the cross-site callback POST,
  // so the return-to target is read from its own cookie.
  describe('return-to target (RA-403)', () => {
    const cookie = (overrides = {}) => ({
      postLoginRedirect: {
        target: '/work-items/42',
        role: 'standard',
        ...overrides
      }
    })

    test('returns the user to the page they asked for', async () => {
      const { request } = makeRequest({ state: cookie() })
      const { regulatorCallbackController } = buildOk({
        oidcCallback: signedIn()
      })

      const result = await regulatorCallbackController(request, h)

      expect(result.redirected).toBe('/work-items/42')
    })

    test('clears the cookie once it has been used', async () => {
      const { request } = makeRequest({ state: cookie() })
      const { regulatorCallbackController } = buildOk({
        oidcCallback: signedIn()
      })

      const result = await regulatorCallbackController(request, h)

      expect(result.unstated).toContain('postLoginRedirect')
    })

    test('lands on the work items list when the target needs a role this login does not hold', async () => {
      const { request } = makeRequest({
        state: cookie({ role: 'support-readonly' })
      })
      const { regulatorCallbackController } = buildOk({
        oidcCallback: signedIn()
      })

      const result = await regulatorCallbackController(request, h)

      expect(result.redirected).toBe('/work-items')
    })

    test('never redirects off-site, whatever the cookie says', async () => {
      const { request } = makeRequest({
        state: cookie({ target: '//evil.example/phish' })
      })
      const { regulatorCallbackController } = buildOk({
        oidcCallback: signedIn()
      })

      const result = await regulatorCallbackController(request, h)

      expect(result.redirected).toBe('/work-items')
    })
  })
  test('resets session before storing the authenticated user', async () => {
    const { request, yar, order } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: [REQUIRED_ROLE]
      }
    }))
    const { regulatorCallbackController } = buildOk({
      oidcCallback
    })

    const result = await regulatorCallbackController(request, h)

    expect(yar.reset).toHaveBeenCalled()
    expect(yar.set).toHaveBeenCalledWith(
      'user',
      expect.objectContaining({
        id: 'oid-1',
        email: 'r@d',
        name: 'Reg',
        roles: ['standard']
      })
    )
    // reset() must occur before set('user', ...).
    const resetIdx = order.findIndex(([op]) => op === 'reset')
    const setUserIdx = order.findIndex(
      ([op, k]) => op === 'set' && k === 'user'
    )
    expect(resetIdx).toBeGreaterThanOrEqual(0)
    expect(setUserIdx).toBeGreaterThan(resetIdx)
    expect(result.redirected).toBe('/work-items')
  })

  test('rejects when the id_token roles claim is missing the required regulator role', async () => {
    const { request, yar, logger } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: ['SomeOtherRole']
      }
    }))
    const { regulatorCallbackController } = buildOk({
      oidcCallback
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.viewPath).toBe('error/index')
    expect(result.statusCode).toBe(403)
    expect(yar.set).not.toHaveBeenCalledWith('user', expect.anything())
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        regulatorRole: REQUIRED_ROLE,
        supportUserRole: SUPPORT_ROLE
      }),
      expect.stringContaining('missing required regulator or support user role')
    )
  })

  // RA-446: the neither-role branch is the normal shape of an offboarding
  // / access-review revocation (the app role removed outright, not swapped
  // for the support-user role) — without desyncing here too, a caller who
  // loses access this way stays in the assignable-users directory for the
  // full inactivity window despite failing login on every attempt.
  test('removes the caller from the assignable-users directory when neither role is present', async () => {
    const { request } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: ['SomeOtherRole']
      }
    }))
    const syncAssignableUser = vi.fn(async () => {})
    const desyncAssignableUser = vi.fn(async () => {})
    const { regulatorCallbackController } = buildOk({
      oidcCallback,
      syncAssignableUser,
      desyncAssignableUser
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.statusCode).toBe(403)
    expect(desyncAssignableUser).toHaveBeenCalledWith('oid-1')
    expect(syncAssignableUser).not.toHaveBeenCalled()
  })

  test('still returns the access-denied page when the directory desync fails on a neither-role login', async () => {
    const { request, logger } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: ['SomeOtherRole']
      }
    }))
    const desyncAssignableUser = vi.fn(async () => {
      throw new Error('redis unavailable')
    })
    const { regulatorCallbackController } = buildOk({
      oidcCallback,
      desyncAssignableUser
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.viewPath).toBe('error/index')
    expect(result.statusCode).toBe(403)
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        err: expect.objectContaining({ message: 'redis unavailable' })
      }),
      expect.stringContaining('assignable-user directory sync failed')
    )
  })

  test('grants a support-readonly session when the id_token roles claim has the support user role', async () => {
    const { request, yar } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-support',
        preferred_username: 's@d',
        name: 'Support',
        roles: [SUPPORT_ROLE]
      }
    }))
    const { regulatorCallbackController } = buildOk({
      oidcCallback
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.redirected).toBe('/work-items')
    expect(yar.set).toHaveBeenCalledWith(
      'user',
      expect.objectContaining({
        id: 'oid-support',
        roles: ['support-readonly']
      })
    )
  })

  // RA-446: keep the real-Entra-ID assignable-users directory in sync with
  // the same role check login already performs.
  test('upserts the caller into the assignable-users directory on a regulator-role login', async () => {
    const { request } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: [REQUIRED_ROLE]
      }
    }))
    const syncAssignableUser = vi.fn(async () => {})
    const desyncAssignableUser = vi.fn(async () => {})
    const { regulatorCallbackController } = buildOk({
      oidcCallback,
      syncAssignableUser,
      desyncAssignableUser
    })

    await regulatorCallbackController(request, h)

    expect(syncAssignableUser).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'oid-1', email: 'r@d', name: 'Reg' })
    )
    expect(desyncAssignableUser).not.toHaveBeenCalled()
  })

  test('removes the caller from the assignable-users directory on a support-readonly login', async () => {
    const { request } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-support',
        preferred_username: 's@d',
        name: 'Support',
        roles: [SUPPORT_ROLE]
      }
    }))
    const syncAssignableUser = vi.fn(async () => {})
    const desyncAssignableUser = vi.fn(async () => {})
    const { regulatorCallbackController } = buildOk({
      oidcCallback,
      syncAssignableUser,
      desyncAssignableUser
    })

    await regulatorCallbackController(request, h)

    expect(desyncAssignableUser).toHaveBeenCalledWith('oid-support')
    expect(syncAssignableUser).not.toHaveBeenCalled()
  })

  test('login still succeeds when the assignable-users directory write fails', async () => {
    const { request, yar, logger } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg',
        roles: [REQUIRED_ROLE]
      }
    }))
    const syncAssignableUser = vi.fn(async () => {
      throw new Error('redis unavailable')
    })
    const { regulatorCallbackController } = buildOk({
      oidcCallback,
      syncAssignableUser
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.redirected).toBe('/work-items')
    expect(yar.set).toHaveBeenCalledWith('user', expect.anything())
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        err: expect.objectContaining({ message: 'redis unavailable' })
      }),
      expect.stringContaining('assignable-user directory sync failed')
    )
  })

  test('rejects when the id_token has no roles claim at all', async () => {
    const { request, yar } = makeRequest()
    const oidcCallback = vi.fn(async () => ({
      idToken: 't',
      claims: {
        oid: 'oid-1',
        preferred_username: 'r@d',
        name: 'Reg'
      }
    }))
    const { regulatorCallbackController } = buildOk({
      oidcCallback
    })

    const result = await regulatorCallbackController(request, h)

    expect(result.viewPath).toBe('error/index')
    expect(result.statusCode).toBe(403)
    expect(yar.set).not.toHaveBeenCalledWith('user', expect.anything())
  })
})

// RA-306.
describe('logoutController', () => {
  test('destroys the whole session, not just the user key (AC01/AC02)', async () => {
    const { request, yar } = makeRequest({
      session: {
        user: { id: 'oid', roles: ['standard'] },
        workItemsFilters: { status: 'open' }
      }
    })
    const { logoutController } = buildOk()

    await logoutController(request, h)

    expect(yar.reset).toHaveBeenCalledTimes(1)
    // clear('user') would have left the rest of the session (and the
    // session id) intact — that is the bug this replaced.
    expect(yar.clear).not.toHaveBeenCalled()
    expect(yar._store).toEqual({})
  })

  // RA-449.
  test('redirects to the logged-out page rather than straight to Entra ID', async () => {
    const { request } = makeRequest({ session: { user: { id: 'oid' } } })
    const { logoutController } = buildOk()

    await logoutController(request, h)

    expect(h.redirect).toHaveBeenCalledWith('/auth/logged-out')
  })

  test('resets the session before redirecting', async () => {
    const { request, order } = makeRequest({ session: { user: { id: 'a' } } })
    const { logoutController } = buildOk()

    await logoutController(request, h)

    // The idToken and user lookups are reads that must happen before reset()
    // wipes them (user.id feeds the RA-462 registry cleanup), but they are
    // read-only and don't affect the RA-306 guarantee that reset() runs
    // before anything is redirected.
    expect(order).toEqual([['get', 'idToken'], ['get', 'user'], ['reset']])
  })

  test('is safe to call when there is no session to destroy', async () => {
    const { request, yar } = makeRequest()
    const { logoutController } = buildOk()

    await expect(logoutController(request, h)).resolves.toBeDefined()
    expect(yar.reset).toHaveBeenCalledTimes(1)
    expect(h.redirect).toHaveBeenCalledWith('/auth/logged-out')
  })

  // RA-437.
  test('ends the Entra ID session too when signed in via real Entra ID', async () => {
    const { request, yar } = makeRequest({
      session: { user: { id: 'oid' }, idToken: 'the-entra-id-token' }
    })
    const { logoutController } = buildOk()

    await logoutController(request, h)

    expect(yar.reset).toHaveBeenCalledTimes(1)
    expect(h.redirect).toHaveBeenCalledTimes(1)
    const [redirectUrl] = h.redirect.mock.calls[0]
    const url = new URL(redirectUrl)

    expect(url.origin + url.pathname).toBe(provider.logoutUrl)
    expect(url.searchParams.get('id_token_hint')).toBe('the-entra-id-token')
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe(
      'http://localhost:3000/auth/logout'
    )
  })

  test('reads the id_token before resetting the session, then resets before redirecting', async () => {
    const { request, order } = makeRequest({
      session: { user: { id: 'oid' }, idToken: 'the-entra-id-token' }
    })
    const { logoutController } = buildOk()

    await logoutController(request, h)

    // RA-462: `user` is also read before reset() to feed the best-effort
    // registry cleanup — read-only, and still ahead of reset().
    expect(order).toEqual([['get', 'idToken'], ['get', 'user'], ['reset']])
  })

  // RA-437: post_logout_redirect_uri must be /auth/logout — that's the
  // only URL registered in the Entra app registration's allowed logout
  // redirect list. This proves the round trip through it doesn't
  // reopen RA-449: by the time Entra redirects back to /auth/logout, the
  // session (and its id_token) is already gone, so the second pass falls
  // through to a plain local sign-out instead of looping back to Entra.
  test('a second hit to /auth/logout, as Entra redirects back to, lands on the interstitial rather than looping back to Entra', async () => {
    const { request: firstRequest } = makeRequest({
      session: { user: { id: 'oid' }, idToken: 'the-entra-id-token' }
    })
    const { logoutController } = buildOk()

    await logoutController(firstRequest, h)
    h.redirect.mockClear()

    // Entra redirects the browser back to /auth/logout — a fresh request,
    // with no session left (the reset() above already cleared it).
    const { request: secondRequest } = makeRequest()

    await logoutController(secondRequest, h)

    expect(h.redirect).toHaveBeenCalledWith('/auth/logged-out')
  })
})

// RA-449.
describe('loggedOutController', () => {
  test('renders the logged-out view', () => {
    const { request } = makeRequest()

    const result = loggedOutController(request, h)

    expect(h.view).toHaveBeenCalledWith('auth/logged-out', {
      pageTitle: 'You have been signed out',
      loginPath: '/auth/regulator/login'
    })
    expect(result.viewPath).toBe('auth/logged-out')
  })
})

// RA-537: the end-session endpoint comes from the Entra ID discovery
// document. Sign-in itself is the OIDC plugin's (RA-880).
describe('Entra ID discovery for logout', () => {
  const INTERNAL = 'http://entra-stub:3200'
  const EXTERNAL = 'http://localhost:3200'
  const DISCOVERY_URL = `${INTERNAL}/.well-known/openid-configuration`
  const discoveryDoc = {
    issuer: EXTERNAL,
    authorization_endpoint: `${EXTERNAL}/authorize`,
    token_endpoint: `${INTERNAL}/token`,
    jwks_uri: `${INTERNAL}/.well-known/jwks.json`,
    end_session_endpoint: `${EXTERNAL}/logout`
  }
  const keys = {
    clientId: config.get('auth.azureEntraId.clientId'),
    clientSecret: config.get('auth.azureEntraId.clientSecret'),
    discoveryUrl: config.get('auth.azureEntraId.discoveryUrl')
  }

  beforeEach(() => {
    config.set('auth.azureEntraId.clientId', 'epr-register-enrol-management-fe')
    config.set('auth.azureEntraId.clientSecret', 'stub-client-secret')
    config.set('auth.azureEntraId.discoveryUrl', DISCOVERY_URL)
  })

  afterEach(() => {
    config.set('auth.azureEntraId.clientId', keys.clientId)
    config.set('auth.azureEntraId.clientSecret', keys.clientSecret)
    config.set('auth.azureEntraId.discoveryUrl', keys.discoveryUrl)
    _clearEntraEndpointCache()
  })

  const signedInRequest = () =>
    makeRequest({
      session: { user: { id: 'oid-1' }, idToken: 'the-id-token' }
    })

  test('logout redirects to the discovered end_session_endpoint', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => discoveryDoc
    }))
    const { logoutController } = createAuthControllers({ fetchImpl })

    const result = await logoutController(signedInRequest().request, h)

    expect(fetchImpl).toHaveBeenCalledWith(DISCOVERY_URL, expect.anything())
    const url = new URL(result.redirected)
    expect(url.origin + url.pathname).toBe(`${EXTERNAL}/logout`)
    expect(url.searchParams.get('id_token_hint')).toBe('the-id-token')
  })

  test('logout still ends the local session and lands on the logged-out page when discovery is down', async () => {
    const { request, yar, logger } = signedInRequest()
    const { logoutController } = createAuthControllers({
      getProviderConfig: vi.fn(async () => {
        throw new Error('Entra ID OIDC discovery failed: 503')
      })
    })

    await logoutController(request, h)

    expect(yar.reset).toHaveBeenCalledTimes(1)
    expect(h.redirect).toHaveBeenCalledWith('/auth/logged-out')
    expect(logger.warn).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('Entra ID discovery failed')
    )
  })
})
