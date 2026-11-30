import { describe, expect, test } from 'vitest'

import { buildDeaccreditOverseasSiteHeader } from './case-header.js'

const SHARED_HEADER = {
  backHref: '/work-items',
  backText: 'Applications',
  applicationRef: 'IYC-ORS-2026-00004'
}

function headerFor(payload, workItem = {}) {
  return buildDeaccreditOverseasSiteHeader({
    header: SHARED_HEADER,
    workItem: {
      id: 'w-1',
      typeId: 'deaccredit-overseas-site',
      stateId: 'submitted',
      submittedAt: '2026-11-03T10:00:00Z',
      ...workItem,
      payload
    },
    assignment: null
  })
}

function metaValue(header, key) {
  return header.meta.find((entry) => entry.key === key)?.value
}

describe('RA-813: ORS withdrawal case header', () => {
  test('AC1: shows the reference above the "Site name (ORS ID)" title', () => {
    const header = headerFor({ site: { siteName: 'Denmark PR', orsId: '7' } })

    expect(header.caption).toBe('IYC-ORS-2026-00004')
    expect(header.title).toBe('Denmark PR (7)')
  })

  test('AC1: shows the location, material, accreditation number and date submitted', () => {
    const header = headerFor({
      accreditationReference: 'ACC-1',
      material: 'Plastic',
      site: {
        addressLine1: 'Ejbyvvej 12',
        townOrCity: 'Copenhagen',
        country: 'Denmark'
      }
    })

    expect(metaValue(header, 'location')).toBe(
      'Ejbyvvej 12, Copenhagen, Denmark'
    )
    expect(metaValue(header, 'accreditation-number')).toBe('ACC-1')
    expect(metaValue(header, 'date-added')).toBe('03 Nov 2026')
    expect(header.meta.map((entry) => entry.key)).toEqual(
      expect.arrayContaining([
        'request-type',
        'status',
        'assigned-to',
        'due-on',
        'material'
      ])
    )
  })

  test('shows the charge as "-" whatever the site carries', () => {
    const header = headerFor({ site: { chargePence: 0 } })

    expect(metaValue(header, 'charge')).toBe('-')
  })

  test('shows the payment date the caseworker recorded', () => {
    const header = headerFor({
      paymentDate: '2026-11-01T00:00:00Z',
      site: {}
    })

    expect(metaValue(header, 'payment-date')).toBe('01 Nov 2026')
  })

  test('says the payment date is not received before duly making', () => {
    const header = headerFor({ site: {} })

    expect(metaValue(header, 'payment-date')).not.toBe('-')
  })
})
