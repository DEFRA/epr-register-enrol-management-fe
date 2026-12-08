import { describe, expect, test } from 'vitest'

import { isOrsQueryType } from './ors-query-type.js'

describe('isOrsQueryType (RA-667)', () => {
  test.each(['add-overseas-site', 'add-new-overseas-site'])(
    '%s is queried as an add-ORS is',
    (typeId) => {
      expect(isOrsQueryType(typeId)).toBe(true)
    }
  )

  test.each(['re-accreditation', 'update-overseas-site', undefined])(
    '%s is not',
    (typeId) => {
      expect(isOrsQueryType(typeId)).toBe(false)
    }
  )
})
