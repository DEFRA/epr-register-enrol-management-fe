import { describe, expect, test } from 'vitest'

import { buildDecisionMetadata } from './re-accreditation-decision-metadata.js'

const anItem = (stateId, payload) => ({
  id: 'wi-1',
  stateId,
  payload: { accreditationId: 'A27ER5000270036WO', ...payload }
})

describe('buildDecisionMetadata valid from date (RA-854 AC11)', () => {
  test.each(['approved-pending-contact', 'approved'])(
    'formats the stored date in %s',
    (stateId) => {
      expect(
        buildDecisionMetadata(anItem(stateId, { effectiveDate: '2027-05-03' }))
          .validFromDateFormatted
      ).toBe('3 May 2027')
    }
  )

  test('has none for an item approved before RA-854', () => {
    expect(
      buildDecisionMetadata(anItem('approved', {})).validFromDateFormatted
    ).toBeNull()
  })
})
