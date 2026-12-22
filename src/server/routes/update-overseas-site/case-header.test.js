import { describe, expect, test } from 'vitest'

import { buildUpdateOverseasSiteHeader } from './case-header.js'

const NO_VALUE = '-'

const SHARED_HEADER = {
  backHref: '/work-items',
  backText: 'Applications',
  applicationRef: 'IYC-ORS-2026-00004',
  caption: 'Submission reference SUB-2026-0004'
}

function headerFor(payload) {
  return buildUpdateOverseasSiteHeader({
    header: SHARED_HEADER,
    workItem: {
      id: 'w-1',
      typeId: 'update-overseas-site',
      stateId: 'submitted',
      payload
    },
    assignment: null
  })
}

function metaKeys(header) {
  return header.meta.map((entry) => entry.key)
}

function metaValue(header, key) {
  return header.meta.find((entry) => entry.key === key)?.value
}

describe('RA-782: ORS update case header', () => {
  test('titles with the site, under the shared submission reference caption (RA-936)', () => {
    const header = headerFor({ site: { siteName: 'Denmark PR', orsId: '7' } })

    expect(header.caption).toBe('Submission reference SUB-2026-0004')
    expect(header.applicationRef).toBe('IYC-ORS-2026-00004')
    expect(header.title).toBe('Denmark PR (7)')
  })

  test('has the eight meta items, with no location (the Application summary has it)', () => {
    const header = headerFor({
      accreditationReference: 'ACC-1',
      site: {
        addressLine1: 'Ejbyvvej 12',
        townOrCity: 'Copenhagen',
        country: 'Denmark'
      }
    })

    expect(metaKeys(header)).toEqual([
      'request-type',
      'status',
      'assigned-to',
      'due-on',
      'accreditation-number',
      'material',
      'charge',
      'payment-date'
    ])
    expect(metaValue(header, 'accreditation-number')).toBe('ACC-1')
  })

  test('the accreditation number reads the dash when there is none', () => {
    expect(metaValue(headerFor({}), 'accreditation-number')).toBe(NO_VALUE)
  })

  test('AC4: the charge and payment date read "-", whatever the payload says', () => {
    const header = headerFor({
      paymentDate: '2027-02-12',
      site: { chargePence: 0 }
    })

    expect(metaValue(header, 'charge')).toBe('-')
    expect(metaValue(header, 'payment-date')).toBe('-')
  })
})

describe('RA-683: a registered ORS update case header', () => {
  test('shows the registration number, not an accreditation number', () => {
    const header = headerFor({
      registrationReference: 'R26EX0500180001PL',
      accreditationReference: 'A26EX0500180001PL',
      site: { siteName: 'Denmark PR', orsId: '7', selected: false }
    })

    expect(metaKeys(header)).toContain('registration-number')
    expect(metaKeys(header)).not.toContain('accreditation-number')
    expect(metaValue(header, 'registration-number')).toBe('R26EX0500180001PL')
  })

  test('an approved ORS keeps the accreditation number', () => {
    const header = headerFor({
      registrationReference: 'R26EX0500180001PL',
      accreditationReference: 'A26EX0500180001PL',
      site: { siteName: 'Denmark PR', orsId: '7', selected: true }
    })

    expect(metaValue(header, 'accreditation-number')).toBe('A26EX0500180001PL')
  })
})
