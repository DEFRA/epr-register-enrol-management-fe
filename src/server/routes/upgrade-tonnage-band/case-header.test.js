import { describe, expect, test } from 'vitest'

import { buildUpgradeTonnageBandHeader } from './case-header.js'

const NO_VALUE = '-'

const SHARED_HEADER = {
  backHref: '/work-items',
  backText: 'Applications',
  applicationRef: 'IYC-TON-2026-0021'
}

function headerFor(payload, workItem = {}) {
  return buildUpgradeTonnageBandHeader({
    header: SHARED_HEADER,
    workItem: {
      id: 'w-1',
      typeId: 'upgrade-tonnage-band',
      stateId: 'submitted',
      typeDisplayName: 'Upgrade tonnage',
      submittedAt: '2027-02-11T10:00:00Z',
      ...workItem,
      payload
    },
    assignment: null
  })
}

function meta(header) {
  return header.meta.map(({ key, label, value }) => [key, label, value])
}

function metaValue(header, key) {
  return header.meta.find((entry) => entry.key === key)?.value
}

describe('RA-838: tonnage band upgrade case header', () => {
  test('titles with the organisation and its number, with no caption (the breadcrumb has the reference)', () => {
    const header = headerFor({
      organisationName: 'Berlin steel GmbH',
      operatorOrgNumber: 500511
    })

    expect(header.caption).toBeUndefined()
    expect(header.title).toBeUndefined()
    expect(header.applicationRef).toBe('IYC-TON-2026-0021')
    expect(header.organisationName).toBe('Berlin steel GmbH')
    expect(header.organisationId).toBe(500511)
  })

  test('AC10: has the type, status, assignee, due date, accreditation number, material, charge, payment date and submitted date', () => {
    const header = headerFor({
      accreditationReference: 'A26EX5005110001PL',
      material: 'Plastic',
      chargePence: 173800,
      paymentDate: '2027-02-12'
    })

    expect(meta(header)).toEqual([
      ['request-type', 'Application type', 'Upgrade tonnage'],
      ['status', 'Application status', 'submitted'],
      ['assigned-to', 'Assigned to', 'Unassigned'],
      ['due-on', 'Due date', NO_VALUE],
      ['accreditation-number', 'Accreditation number', 'A26EX5005110001PL'],
      ['material', 'Material', 'Plastic'],
      ['charge', 'Charge', '£1,738.00'],
      ['payment-date', 'Payment date', '12 Feb 2027'],
      ['submitted-date', 'Submitted date', '11 Feb 2027']
    ])
  })

  test('reads the charge from the top of the payload, not a site', () => {
    expect(metaValue(headerFor({ site: { chargePence: 100 } }), 'charge')).toBe(
      NO_VALUE
    )
  })

  test('says the payment is not received until there is a payment date', () => {
    expect(metaValue(headerFor({ chargePence: 173800 }), 'payment-date')).toBe(
      'Not received'
    )
  })

  test('reads the dash for a missing organisation, accreditation number and submitted date', () => {
    const header = headerFor({}, { submittedAt: null })

    expect(header.organisationName).toBe(NO_VALUE)
    expect(header.organisationId).toBeNull()
    expect(metaValue(header, 'accreditation-number')).toBe(NO_VALUE)
    expect(metaValue(header, 'submitted-date')).toBe(NO_VALUE)
  })
})
