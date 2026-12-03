import { describe, expect, test } from 'vitest'

import { config } from './config.js'

describe('session.idleTimeoutMs config (RA-857)', () => {
  test('defaults to 20 minutes', () => {
    expect(config.get('session.idleTimeoutMs')).toBe(1200000)
  })
})
