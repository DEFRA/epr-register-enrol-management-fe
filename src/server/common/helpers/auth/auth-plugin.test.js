import hapi from '@hapi/hapi'
import Yar from '@hapi/yar'

import { config } from '#/config/config.js'
import { authPlugin } from './auth-plugin.js'

async function buildServer() {
  const server = hapi.server()
  await server.register([
    { plugin: Yar, options: { cookieOptions: { password: 'x'.repeat(32) } } }
  ])
  await server.register(authPlugin)
  server.route({
    method: 'GET',
    path: '/whoami',
    handler: (request) => request.auth.credentials
  })
  server.route({
    method: 'GET',
    path: '/public',
    options: { auth: false },
    handler: () => 'ok'
  })
  // Starts the yar session cache, which yar.reset() needs (RA-857).
  await server.initialize()
  return server
}

describe('authPlugin (production yar-session scheme)', () => {
  test('rejects a request with no session user', async () => {
    const server = await buildServer()
    const res = await server.inject({ method: 'GET', url: '/whoami' })
    expect(res.statusCode).toBe(302)
    expect(res.headers.location).toMatch(/^\/auth\/regulator\/login/)
  })

  test('authenticates a request carrying a yar session user, mapping roles onto scope', async () => {
    const server = await buildServer()
    server.ext('onPreAuth', (request, h) => {
      request.yar.set('user', {
        id: 'user-1',
        name: 'Test User',
        roles: ['standard']
      })
      return h.continue
    })

    const res = await server.inject({ method: 'GET', url: '/whoami' })

    expect(res.statusCode).toBe(200)
    expect(res.result).toMatchObject({
      id: 'user-1',
      name: 'Test User',
      roles: ['standard'],
      scope: ['standard']
    })
  })

  test('defaults scope to an empty array when the session user has no roles', async () => {
    const server = await buildServer()
    server.ext('onPreAuth', (request, h) => {
      request.yar.set('user', { id: 'user-2', name: 'No Roles' })
      return h.continue
    })

    const res = await server.inject({ method: 'GET', url: '/whoami' })

    expect(res.statusCode).toBe(200)
    expect(res.result.scope).toEqual([])
  })

  test('routes opting out with auth: false are unaffected', async () => {
    const server = await buildServer()
    const res = await server.inject({ method: 'GET', url: '/public' })
    expect(res.statusCode).toBe(200)
    expect(res.result).toBe('ok')
  })

  test('sets `session` as the default authentication strategy', async () => {
    const server = await buildServer()
    // No explicit `auth` option on the route above — it only gets protected
    // if `session` was registered as the default strategy.
    const res = await server.inject({ method: 'GET', url: '/whoami' })
    expect(res.statusCode).toBe(302)
  })

  // RA-857.
  test('drops an idle session and sends the caller to login with re-authentication flagged', async () => {
    const server = await buildServer()
    const idleTimeoutMs = config.get('session.idleTimeoutMs')
    server.ext('onPreAuth', (request, h) => {
      request.yar.set('user', { id: 'user-1', roles: ['standard'] })
      request.yar.set('lastActivityAt', Date.now() - idleTimeoutMs)
      return h.continue
    })
    let session
    server.ext('onPreResponse', (request, h) => {
      session = {
        user: request.yar.get('user'),
        reauthRequiredAt: request.yar.get('reauthRequiredAt')
      }
      return h.continue
    })

    const res = await server.inject({ method: 'GET', url: '/whoami' })

    expect(res.statusCode).toBe(302)
    expect(res.headers.location).toMatch(/^\/auth\/regulator\/login/)
    expect(session.user ?? null).toBeNull()
    expect(session.reauthRequiredAt).toEqual(expect.any(Number))
  })

  // RA-857.
  test('refreshes lastActivityAt on an active session', async () => {
    const server = await buildServer()
    const before = Date.now() - 60000
    server.ext('onPreAuth', (request, h) => {
      request.yar.set('user', { id: 'user-1', roles: ['standard'] })
      request.yar.set('lastActivityAt', before)
      return h.continue
    })
    let lastActivityAt
    server.ext('onPreResponse', (request, h) => {
      lastActivityAt = request.yar.get('lastActivityAt')
      return h.continue
    })

    const res = await server.inject({ method: 'GET', url: '/whoami' })

    expect(res.statusCode).toBe(200)
    expect(lastActivityAt).toBeGreaterThan(before)
  })
})
