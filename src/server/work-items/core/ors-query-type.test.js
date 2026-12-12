import { describe, expect, test } from 'vitest'

import { isOrsQueryType } from './ors-query-type.js'

describe('isOrsQueryType (RA-667)', () => {
  test.each([
    'add-overseas-site',
    'add-new-overseas-site',
    'update-overseas-site' // RA-856
  ])('%s is queried as an add-ORS is', (typeId) => {
    expect(isOrsQueryType(typeId)).toBe(true)
  })

  test.each(['re-accreditation', undefined])('%s is not', (typeId) => {
    expect(isOrsQueryType(typeId)).toBe(false)
  })
})
