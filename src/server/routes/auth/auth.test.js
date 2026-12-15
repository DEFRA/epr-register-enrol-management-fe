import Iron from '@hapi/iron'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { injectWithCrumb } from '#/test-helpers/csrf.js'
import { config } from '#/config/config.js'

const realConfigGet = config.get.bind(config)

// RA-446: the real assignable-users directory is Redis-backed, and these
// sign-in tests do not exercise it.
vi.mock(
  '#/server/common/helpers/auth/assignable-users-store.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    upsertAssignableUser: vi.fn(async () => {}),
    removeAssignableUser: vi.fn(async () => {})
  })
)

describe('auth', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('protected routes are accessible to authenticated test users', async () => {
    const { statusCode } = await server.inject({
      method: 'GET',
      url: '/work-items'
    })

    expect(statusCode).toBe(statusCodes.ok)
  })

  test('health endpoint is publicly accessible (auth: false)', async () => {
    const { statusCode } = await server.inject({
      method: 'GET',
      url: '/health'
    })

    expect(statusCode).toBe(statusCodes.ok)
  })

  test('default test user has the standard caseworker role', async () => {
    const { request } = await server.inject({
      method: 'GET',
      url: '/work-items'
    })

    expect(request.auth.credentials.roles).toEqual(['standard'])
  })

  test('x-test-user-role=standard header switches credentials', async () => {
    const { request } = await server.inject({
      method: 'GET',
      url: '/work-items',
      headers: { 'x-test-user-role': 'standard' }
    })

    expect(request.auth.credentials.roles).toEqual(['standard'])
  })

  test('root path redirects to work items', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/'
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/work-items')
  })

  test('stub login GET returns the chooser page', async () => {
    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: '/auth/stub/login'
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toEqual(expect.stringContaining('Stub Login'))
  })

  // RA-880 (review): an abandoned Entra sign-in leaves its return-to cookie
  // behind for up to 10 minutes. A later stub login must not replay it.
  test('stub login ignores, and clears, a stale Entra return-to cookie', async () => {
    const stale = await Iron.seal(
      { target: '/work-items/42', role: 'standard' },
      config.get('session.cookie.password'),
      Iron.defaults
    )

    const { statusCode, headers } = await injectWithCrumb(server, {
      method: 'POST',
      url: '/auth/stub/login',
      payload: {},
      headers: { cookie: `postLoginRedirect=${stale}` }
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/work-items')
    expect(
      []
        .concat(headers['set-cookie'])
        .find((c) => c.startsWith('postLoginRedirect='))
    ).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/)
  })

  test('stub login POST redirects to /work-items', async () => {
    const { statusCode, headers } = await injectWithCrumb(server, {
      method: 'POST',
      url: '/auth/stub/login',
      payload: {}
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/work-items')
  })

  // RA-335.
  test('stub login GET offers a support user option', async () => {
    const { result } = await server.inject({
      method: 'GET',
      url: '/auth/stub/login'
    })

    expect(result).toEqual(
      expect.stringContaining('data-testid="stub-support-login"')
    )
  })

  test('stub login POST with loginAs=support redirects to /work-items', async () => {
    const { statusCode, headers } = await injectWithCrumb(server, {
      method: 'POST',
      url: '/auth/stub/login',
      payload: { loginAs: 'support' }
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/work-items')
  })

  test('x-test-user-role=support-readonly header switches credentials', async () => {
    const { request } = await server.inject({
      method: 'GET',
      url: '/work-items',
      headers: { 'x-test-user-role': 'support-readonly' }
    })

    expect(request.auth.credentials.roles).toEqual(['support-readonly'])
  })

  test('a support user is rejected (403) from a mutating route', async () => {
    const { statusCode } = await injectWithCrumb(server, {
      method: 'POST',
      url: '/work-items/some-id/self-assign',
      headers: { 'x-test-user-role': 'support-readonly' },
      payload: {}
    })

    expect(statusCode).toBe(statusCodes.forbidden)
  })

  // RA-335: these routes had NO scope check at all before RA-335 — any
  // authenticated session, including a future read-only support user,
  // could reach them. route-scope-coverage.test.js proves the route
  // table is configured correctly (static); these prove Hapi actually
  // enforces it at request time (runtime) — the two are not the same
  // guarantee, and this is the regression the fix exists to prevent.
  // RA-317: the withdraw confirmation POST route was removed (withdraw is an
  // operator-only action, not available in the Case Management service), so
  // it is no longer part of
  // this set.
  test.each([
    ['self-assign', '/work-items/some-id/self-assign'],
    ['apply action', '/work-items/some-id/actions/some-action']
  ])(
    'a support user is rejected (403) from the previously-ungated %s route',
    async (_name, url) => {
      const { statusCode } = await injectWithCrumb(server, {
        method: 'POST',
        url,
        headers: { 'x-test-user-role': 'support-readonly' },
        payload: {}
      })

      expect(statusCode).toBe(statusCodes.forbidden)
    }
  )

  test('a support user is rejected (403) from the previously-ungated submit query route', async () => {
    // /work-items/{id}/query only accepts
    // application/x-www-form-urlencoded (unlike the other 4 previously-
    // ungated routes) — a JSON payload 415s before auth even runs, which
    // would make this pass for the wrong reason.
    const { statusCode } = await injectWithCrumb(server, {
      method: 'POST',
      url: '/work-items/some-id/query',
      headers: {
        'x-test-user-role': 'support-readonly',
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: ''
    })

    expect(statusCode).toBe(statusCodes.forbidden)
  })

  test('regulator login (stub mode) redirects to stub chooser', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/auth/regulator/login'
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/auth/stub/login')
  })

  // RA-449.
  test('logout redirects to the logged-out page', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/auth/logout'
    })

    expect(statusCode).toBe(302)
    expect(headers.location).toBe('/auth/logged-out')
  })

  // The test-mode auth strategy authenticates every injection regardless of
  // route config (see 'protected routes are accessible to authenticated
  // test users' above), so a 200 here wouldn't on its own prove auth: false
  // — check the route config directly too.
  test('logged-out page has auth disabled and is reachable', async () => {
    expect(server.match('get', '/auth/logged-out').settings.auth).toBe(false)

    const { statusCode, payload } = await server.inject({
      method: 'GET',
      url: '/auth/logged-out'
    })

    expect(statusCode).toBe(200)
    expect(payload).toContain('You have been signed out')
    expect(payload).toContain('/auth/regulator/login')
  })
})

// RA-306 (AC03). The browser must not be able to redraw a case management
// page from its back/forward cache after sign out — it has to refetch, so
// that the destroyed session bounces it to sign-in.
describe('no-store on authenticated responses', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('an authenticated page response is marked no-store', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/work-items'
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(headers['cache-control']).toBe('no-store')
    expect(headers.pragma).toBe('no-cache')
    expect(headers.expires).toBe('0')
  })

  test('an authenticated redirect is marked no-store', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/'
    })

    expect(statusCode).toBe(302)
    expect(headers['cache-control']).toBe('no-store')
  })

  test('an authenticated error page is marked no-store', async () => {
    // A 403 on a real (authenticated) route: the Boom goes through
    // catchAll, which swaps it for a rendered view. Proves the extension
    // ordering in server.js still covers the final response.
    const { statusCode, headers } = await injectWithCrumb(server, {
      method: 'POST',
      url: '/work-items/some-id/self-assign',
      headers: { 'x-test-user-role': 'support-readonly' },
      payload: {}
    })

    expect(statusCode).toBe(statusCodes.forbidden)
    expect(headers['cache-control']).toBe('no-store')
  })

  test('a 404 for an unrouted URL is left alone (auth never ran)', async () => {
    // No route matched, so there is no authenticated user and no user
    // data in the response — nothing to protect from the cache.
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/definitely-not-a-route'
    })

    expect(statusCode).toBe(statusCodes.notFound)
    expect(headers['cache-control']).not.toBe('no-store')
  })

  test('static assets stay cacheable', async () => {
    const { headers } = await server.inject({
      method: 'GET',
      url: '/favicon.ico'
    })

    expect(headers['cache-control']).not.toBe('no-store')
    expect(headers.pragma).toBeUndefined()
  })

  test('the sign-in page is not forced to no-store', async () => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: '/auth/stub/login'
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(headers['cache-control']).not.toBe('no-store')
  })
})

// RA-537: hybrid mode — the stub login page plus Entra ID sign-in (the real
// service on dev, the Entra ID stub on test/perf-test). Discovery is mocked
// so no test reaches the network.
const STUB_PROVIDER = {
  discoveryUrl: 'http://entra-stub:3200/.well-known/openid-configuration',
  scopes: ['openid', 'profile', 'email'],
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  callbackUrl: 'http://localhost:3000/auth/regulator/callback',
  authUrl: 'http://localhost:3200/authorize',
  tokenUrl: 'http://entra-stub:3200/token',
  jwksUri: 'http://entra-stub:3200/.well-known/jwks.json',
  issuer: 'http://localhost:3200',
  logoutUrl: 'http://localhost:3200/logout'
}

vi.mock(
  '#/server/common/helpers/auth/providers/azure-entra-id.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    resolveAzureEntraIdProvider: vi.fn(async () => STUB_PROVIDER)
  })
)

// RA-880: Entra ID sign-in goes through @defra/hapi-auth-oidc, which talks to
// the identity provider with the global fetch. This stands in for Entra ID
// (or its stub): the discovery document, the token endpoint and the JWKS.
const entraDiscoveryDoc = ({ external, internal }) => ({
  issuer: external,
  authorization_endpoint: `${external}/authorize`,
  token_endpoint: `${internal}/token`,
  jwks_uri: `${internal}/jwks`,
  end_session_endpoint: `${external}/logout`,
  response_types_supported: ['code'],
  response_modes_supported: ['query', 'form_post'],
  grant_types_supported: ['authorization_code'],
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
  token_endpoint_auth_methods_supported: ['client_secret_post'],
  code_challenge_methods_supported: ['S256']
})

async function createEntraIdentityProvider({ clientId, roles, origins }) {
  const doc = entraDiscoveryDoc(origins)
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: 'k1',
    alg: 'RS256',
    use: 'sig'
  }
  const requests = []

  const json = (body) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    })

  const idToken = () =>
    new SignJWT({
      oid: 'oid-1',
      name: 'Reg Ulator',
      preferred_username: 'reg@example.gov.uk',
      roles
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(doc.issuer)
      .setAudience(clientId)
      .setSubject('sub-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey)

  const fetchStub = vi.fn(async (input, init) => {
    const url = typeof input === 'string' ? input : (input.url ?? String(input))
    requests.push({ url, init })
    if (url.endsWith('/.well-known/openid-configuration')) {
      return json(doc)
    }
    if (url === doc.jwks_uri) {
      return json({ keys: [jwk] })
    }
    if (url === doc.token_endpoint) {
      return json({
        token_type: 'Bearer',
        access_token: 'access-token',
        expires_in: 3600,
        id_token: await idToken()
      })
    }
    throw new Error(`Unexpected request to ${url}`)
  })

  return { fetchStub, requests, doc }
}

const cookieNamed = (response, name) =>
  response.headers['set-cookie']
    ?.find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0]
describe.each([
  [
    'ENTRA_TENANT_ID',
    { 'auth.azureEntraId.tenantId': 'Defradev.onmicrosoft.com' }
  ],
  [
    'ENTRA_DISCOVERY_URL',
    { 'auth.azureEntraId.discoveryUrl': STUB_PROVIDER.discoveryUrl }
  ]
])(
  'Entra ID sign-in alongside stub login (client id + %s)',
  (_label, entraConfig) => {
    let entraServer
    let identityProvider

    beforeAll(async () => {
      const overrides = {
        'auth.azureEntraId.clientId': 'test-client-id',
        ...entraConfig
      }
      vi.spyOn(config, 'get').mockImplementation((key) =>
        key in overrides ? overrides[key] : realConfigGet(key)
      )
      // Real Entra ID is https throughout; the Entra ID stub is plain http,
      // external to the browser and internal to the service.
      const origins =
        'auth.azureEntraId.tenantId' in entraConfig
          ? {
              external: 'https://login.example.test',
              internal: 'https://login.example.test'
            }
          : {
              external: 'http://localhost:3200',
              internal: 'http://entra-stub:3200'
            }
      identityProvider = await createEntraIdentityProvider({
        origins,
        clientId: 'test-client-id',
        roles: [config.get('auth.azureEntraId.regulatorRoleValue')]
      })
      vi.stubGlobal('fetch', identityProvider.fetchStub)
      entraServer = await createServer()
      await entraServer.initialize()
    })

    afterAll(async () => {
      await entraServer?.stop({ timeout: 0 })
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    test('shows the Entra ID button on the stub login page', async () => {
      const { result, statusCode } = await entraServer.inject({
        method: 'GET',
        url: '/auth/stub/login'
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(result).toContain('data-testid="entra-id-login"')
      expect(result).toContain('href="/auth/regulator/entra-id"')
    })

    test('the Entra ID login route asks Entra ID for the code in a form_post body, not the URL', async () => {
      const { statusCode, headers } = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })

      const authorizeUrl = new URL(headers.location)
      expect(statusCode).toBe(statusCodes.redirect)
      expect(authorizeUrl.origin + authorizeUrl.pathname).toBe(
        identityProvider.doc.authorization_endpoint
      )
      expect(authorizeUrl.searchParams.get('response_mode')).toBe('form_post')
      expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe(
        'S256'
      )
      expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
        STUB_PROVIDER.callbackUrl
      )
    })

    test('sign-in state travels in a cookie the browser will send on the cross-site POST back', async () => {
      const response = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })

      const cookie = response.headers['set-cookie'].find((c) =>
        c.startsWith('hapi-auth-oidc=')
      )
      expect(cookie).toContain('SameSite=None')
      expect(cookie).toContain('Secure')
      expect(cookie).toContain('HttpOnly')
    })

    test('a full sign-in: the code arrives in a POST body and starts a session', async () => {
      const login = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })
      const state = new URL(login.headers.location).searchParams.get('state')

      const callback = await entraServer.inject({
        method: 'POST',
        url: '/auth/regulator/callback',
        headers: {
          cookie: cookieNamed(login, 'hapi-auth-oidc'),
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({ code: 'the-code', state }).toString()
      })

      expect(callback.statusCode).toBe(statusCodes.redirect)
      expect(callback.headers.location).toBe('/work-items')
      expect(callback.headers['set-cookie'].join(';')).toContain('session')
    })

    // RA-880: the session cookie is SameSite=Lax, so it is not sent on the
    // cross-site POST back from Entra ID. The return-to target (RA-403) rides
    // in its own cookie.
    test('sends the user back to the page they asked for, read from the return-to cookie', async () => {
      const login = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })
      const state = new URL(login.headers.location).searchParams.get('state')
      const returnTo = await Iron.seal(
        { target: '/work-items/42', role: 'standard' },
        config.get('session.cookie.password'),
        Iron.defaults
      )

      const callback = await entraServer.inject({
        method: 'POST',
        url: '/auth/regulator/callback',
        headers: {
          cookie: `${cookieNamed(login, 'hapi-auth-oidc')}; postLoginRedirect=${returnTo}`,
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({ code: 'the-code', state }).toString()
      })

      expect(callback.statusCode).toBe(statusCodes.redirect)
      expect(callback.headers.location).toBe('/work-items/42')
    })

    test('ignores a return-to cookie that was not sealed by this service', async () => {
      const login = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })
      const state = new URL(login.headers.location).searchParams.get('state')

      const callback = await entraServer.inject({
        method: 'POST',
        url: '/auth/regulator/callback',
        headers: {
          cookie: `${cookieNamed(login, 'hapi-auth-oidc')}; postLoginRedirect=%2Fevil`,
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({ code: 'the-code', state }).toString()
      })

      expect(callback.headers.location).toBe('/work-items')
    })

    test('the code is exchanged at the discovered token endpoint with the client secret in the body', async () => {
      const login = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })
      const state = new URL(login.headers.location).searchParams.get('state')

      await entraServer.inject({
        method: 'POST',
        url: '/auth/regulator/callback',
        headers: {
          cookie: cookieNamed(login, 'hapi-auth-oidc'),
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({ code: 'the-code', state }).toString()
      })

      const tokenRequest = identityProvider.requests.find(
        ({ url }) => url === identityProvider.doc.token_endpoint
      )
      const body = new URLSearchParams(String(tokenRequest.init.body))
      expect(body.get('code')).toBe('the-code')
      expect(body.get('code_verifier')).toEqual(expect.any(String))
      expect(body.get('client_id')).toBe('test-client-id')
    })

    test('a callback whose state does not match the sign-in goes back to login', async () => {
      const login = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/entra-id'
      })

      const callback = await entraServer.inject({
        method: 'POST',
        url: '/auth/regulator/callback',
        headers: {
          cookie: cookieNamed(login, 'hapi-auth-oidc'),
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({
          code: 'the-code',
          state: 'forged'
        }).toString()
      })

      expect(callback.statusCode).toBe(statusCodes.redirect)
      expect(callback.headers.location).toBe('/auth/regulator/login')
    })

    test('a callback with no sign-in cookie goes back to login, not to a 403', async () => {
      const callback = await entraServer.inject({
        method: 'POST',
        url: '/auth/regulator/callback',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        payload: new URLSearchParams({ code: 'c', state: 's' }).toString()
      })

      expect(callback.statusCode).toBe(statusCodes.redirect)
      expect(callback.headers.location).toBe('/auth/regulator/login')
    })

    test('the callback no longer accepts a GET, so no code travels in the URL', async () => {
      const callback = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/callback?code=c&state=s'
      })

      expect(callback.statusCode).toBe(statusCodes.notFound)
    })
    test('the stub login stays the default login route', async () => {
      const { statusCode, headers } = await entraServer.inject({
        method: 'GET',
        url: '/auth/regulator/login'
      })

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe('/auth/stub/login')
    })
  }
)

describe('Entra ID sign-in not offered with a client id but no discovery URL or tenant', () => {
  let partialServer

  beforeAll(async () => {
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'auth.azureEntraId.clientId'
        ? 'test-client-id'
        : realConfigGet(key)
    )
    partialServer = await createServer()
    await partialServer.initialize()
  })

  afterAll(async () => {
    await partialServer?.stop({ timeout: 0 })
    vi.restoreAllMocks()
  })

  test('hides the button and does not register the Entra ID routes', async () => {
    const page = await partialServer.inject({
      method: 'GET',
      url: '/auth/stub/login'
    })
    const entraRoute = await partialServer.inject({
      method: 'GET',
      url: '/auth/regulator/entra-id'
    })

    expect(page.result).not.toContain('data-testid="entra-id-login"')
    expect(entraRoute.statusCode).toBe(statusCodes.notFound)
  })
})

describe('Entra ID button absent without credentials', () => {
  let plainServer

  beforeAll(async () => {
    plainServer = await createServer()
    await plainServer.initialize()
  })

  afterAll(async () => {
    await plainServer?.stop({ timeout: 0 })
  })

  test('does not show Entra ID button when credentials are not set', async () => {
    const { result, statusCode } = await plainServer.inject({
      method: 'GET',
      url: '/auth/stub/login'
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).not.toContain('data-testid="entra-id-login"')
  })
})
// RA-880: ENTRA_RESPONSE_MODE=query, for setups where the browser cannot send
// the cross-site cookies form_post needs (plain http on a host other than
// localhost, as in the e2e compose stack). The code comes back in the URL.
describe('Entra ID sign-in with ENTRA_RESPONSE_MODE=query', () => {
  let queryServer
  let identityProvider

  beforeAll(async () => {
    const overrides = {
      'auth.azureEntraId.clientId': 'test-client-id',
      'auth.azureEntraId.discoveryUrl': STUB_PROVIDER.discoveryUrl,
      'auth.azureEntraId.responseMode': 'query'
    }
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key in overrides ? overrides[key] : realConfigGet(key)
    )
    identityProvider = await createEntraIdentityProvider({
      origins: {
        external: 'http://localhost:3200',
        internal: 'http://entra-stub:3200'
      },
      clientId: 'test-client-id',
      roles: [config.get('auth.azureEntraId.regulatorRoleValue')]
    })
    vi.stubGlobal('fetch', identityProvider.fetchStub)
    queryServer = await createServer()
    await queryServer.initialize()
  })

  afterAll(async () => {
    await queryServer?.stop({ timeout: 0 })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const signIn = async () => {
    const login = await queryServer.inject({
      method: 'GET',
      url: '/auth/regulator/entra-id'
    })
    const state = new URL(login.headers.location).searchParams.get('state')
    return { login, state }
  }

  test('asks Entra ID to return the code in the URL', async () => {
    const { login } = await signIn()

    const authorizeUrl = new URL(login.headers.location)
    expect(authorizeUrl.searchParams.get('response_mode')).toBe('query')
  })

  test('keeps the sign-in cookie SameSite=Lax, so it works over plain http', async () => {
    const { login } = await signIn()

    const cookie = login.headers['set-cookie'].find((c) =>
      c.startsWith('hapi-auth-oidc=')
    )
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).not.toContain('SameSite=None')
  })

  test('a full sign-in: the code arrives in a GET and starts a session', async () => {
    const { login, state } = await signIn()

    const callback = await queryServer.inject({
      method: 'GET',
      url: `/auth/regulator/callback?${new URLSearchParams({ code: 'the-code', state })}`,
      headers: { cookie: cookieNamed(login, 'hapi-auth-oidc') }
    })

    expect(callback.statusCode).toBe(statusCodes.redirect)
    expect(callback.headers.location).toBe('/work-items')
  })

  test('the callback does not accept a POST in this mode', async () => {
    const callback = await queryServer.inject({
      method: 'POST',
      url: '/auth/regulator/callback',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ code: 'c', state: 's' }).toString()
    })

    expect(callback.statusCode).toBe(statusCodes.notFound)
  })

  test('a forged state goes back to login', async () => {
    const { login } = await signIn()

    const callback = await queryServer.inject({
      method: 'GET',
      url: '/auth/regulator/callback?code=the-code&state=forged',
      headers: { cookie: cookieNamed(login, 'hapi-auth-oidc') }
    })

    expect(callback.statusCode).toBe(statusCodes.redirect)
    expect(callback.headers.location).toBe('/auth/regulator/login')
  })
})

test('Entra ID returns the code in a form_post body unless configured otherwise', () => {
  expect(realConfigGet('auth.azureEntraId.responseMode')).toBe('form_post')
})
