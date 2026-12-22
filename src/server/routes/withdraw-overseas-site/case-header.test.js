import { describe, expect, test } from 'vitest'

import { buildWithdrawOverseasSiteHeader } from './case-header.js'

const SHARED_HEADER = {
  backHref: '/work-items',
  backText: 'Applications',
  applicationRef: 'IYC-ORS-2026-00004',
  caption: 'Submission reference SUB-2026-0004'
}

function headerFor(payload, workItem = {}) {
  return buildWithdrawOverseasSiteHeader({
    header: SHARED_HEADER,
    workItem: {
      id: 'w-1',
      typeId: 'withdraw-overseas-site',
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
  test('AC1: titles with "Site name (ORS ID)", under the shared submission reference caption (RA-936)', () => {
    const header = headerFor({ site: { siteName: 'Denmark PR', orsId: '7' } })

    expect(header.caption).toBe('Submission reference SUB-2026-0004')
    expect(header.applicationRef).toBe('IYC-ORS-2026-00004')
    expect(header.title).toBe('Denmark PR (7)')
  })

  test('AC1: has the eight meta items, with no location or submission date', () => {
    const header = headerFor({
      accreditationReference: 'ACC-1',
      material: 'Plastic',
      site: {
        addressLine1: 'Ejbyvvej 12',
        townOrCity: 'Copenhagen',
        country: 'Denmark'
      }
    })

    expect(metaValue(header, 'accreditation-number')).toBe('ACC-1')
    expect(metaValue(header, 'material')).toBe('Plastic')
    expect(header.meta.map((entry) => entry.key)).toEqual([
      'request-type',
      'status',
      'assigned-to',
      'due-on',
      'accreditation-number',
      'material',
      'charge',
      'payment-date'
    ])
  })

  test('shows the charge as "-" whatever the site carries', () => {
    const header = headerFor({ site: { chargePence: 0 } })

    expect(metaValue(header, 'charge')).toBe('-')
  })

  test('shows the payment date as "-" before duly making (AC4b)', () => {
    const header = headerFor({ site: {} })

    expect(metaValue(header, 'payment-date')).toBe('-')
  })

  test('shows the payment date as "-" even when the item holds one (AC4b)', () => {
    const header = headerFor({
      paymentDate: '2026-11-01T00:00:00Z',
      site: {}
    })

    expect(metaValue(header, 'payment-date')).toBe('-')
  })
})
