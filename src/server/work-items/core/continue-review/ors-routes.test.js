import { describe, expect, test } from 'vitest'

import { buildOrsContinueReviewRoutes } from './ors-routes.js'

describe('buildOrsContinueReviewRoutes (RA-698)', () => {
  test('is a single standard-scoped, form-encoded POST', () => {
    const routes = buildOrsContinueReviewRoutes('add-overseas-site')

    expect(routes).toHaveLength(1)
    const [post] = routes
    expect(post.method).toBe('POST')
    expect(post.path).toBe('/work-items/add-overseas-site/{id}/continue-review')
    expect(post.options.auth.scope).toEqual(['standard'])
    expect(post.options.payload.allow).toBe('application/x-www-form-urlencoded')
    expect(typeof post.handler).toBe('function')
  })

  // RA-667: a new ORS registers the same route under its own type id.
  test('takes another type id for its path', () => {
    const [post] = buildOrsContinueReviewRoutes('add-new-overseas-site')

    expect(post.path).toBe(
      '/work-items/add-new-overseas-site/{id}/continue-review'
    )
  })
})
