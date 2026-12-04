import hapi from '@hapi/hapi'
import Yar from '@hapi/yar'
import { afterEach, vi } from 'vitest'

import { config } from '#/config/config.js'

import { stubAuthPlugin, TEST_STANDARD_USER } from './stub-auth-plugin.js'

async function buildServer() {
  const server = hapi.server()
  await server.register(stubAuthPlugin)
  server.route({
    method: 'GET',
    path: '/whoami',
    handler: (request) => ({
      id: request.auth.credentials.id,
      roles: request.auth.credentials.roles
    })
  })
  return server
}

describe('stubAuthPlugin (NODE_ENV=test bypass scheme)', () => {
  test('defaults to TEST_STANDARD_USER when no header is sent', async () => {
    const server = await buildServer()
    const res = await server.inject({ method: 'GET', url: '/whoami' })
    expect(res.statusCode).toBe(200)
    expect(res.result.id).toBe(TEST_STANDARD_USER.id)
  })

  test("accepts x-test-user-role 'standard'", async () => {
    const server = await buildServer()
    const res = await server.inject({
      method: 'GET',
      url: '/whoami',
      headers: { 'x-test-user-role': 'standard' }
    })
    expect(res.statusCode).toBe(200)
    expect(res.result.id).toBe(TEST_STANDARD_USER.id)
  })

  test('rejects unknown x-test-user-role with 400', async () => {
    const server = await buildServer()
    const res = await server.inject({
      method: 'GET',
      url: '/whoami',
      headers: { 'x-test-user-role': 'garbage' }
    })
    expect(res.statusCode).toBe(400)
    expect(res.result.message).toMatch(/x-test-user-role/)
    expect(res.result.message).toMatch(/garbage/)
  })
})

// Outside NODE_ENV=test the stub plugin uses the same yar-session scheme as
// production, reading the user the stub login chooser put in the session.
describe('stubAuthPlugin (local dev yar-session scheme)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function buildDevServer() {
    const realGet = config.get.bind(config)
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'isTest' ? false : realGet(key)
    )
    const server = hapi.server()
    await server.register({
      plugin: Yar,
      options: { cookieOptions: { password: 'x'.repeat(32) } }
    })
    await server.register(stubAuthPlugin)
    server.route({
      method: 'GET',
      path: '/whoami',
      handler: (request) => ({
        id: request.auth.credentials.id,
        scope: request.auth.credentials.scope
      })
    })
    return server
  }

  test('authenticates the user in the session', async () => {
    const server = await buildDevServer()
    server.ext('onPreAuth', (request, h) => {
      request.yar.set('user', { id: 'user-1', roles: ['standard'] })
      return h.continue
    })

    const res = await server.inject({ method: 'GET', url: '/whoami' })

    expect(res.statusCode).toBe(200)
    expect(res.result).toEqual({ id: 'user-1', scope: ['standard'] })
  })

  test('sends a caller with no session user to login', async () => {
    const server = await buildDevServer()

    const res = await server.inject({ method: 'GET', url: '/whoami' })

    expect(res.statusCode).toBe(302)
    expect(res.headers.location).toMatch(/^\/auth\/regulator\/login/)
  })
})
