import { describe, expect, test } from 'vitest'

import { buildAddOverseasSiteSummary } from './application-summary.js'

const NO_VALUE = '-'

const ROW_LABELS = [
  ['site-name', 'Site name'],
  ['location', 'Location'],
  ['ors-id', 'ORS ID'],
  ['coordinates', 'Coordinates'],
  ['contact-name', 'Contact name'],
  ['contact-email', 'Contact email'],
  ['contact-phone', 'Contact phone number'],
  ['recycling-operation', 'Operation code'],
  ['basel-codes', 'Basel/OECD codes'],
  ['repatriated-loads', 'Arrangements for rejected or returned loads'],
  ['conditions-of-export', 'Conditions of export'],
  ['bes-evidence', 'Evidence of broadly equivalent standards']
]

function anInterimSite(overrides = {}) {
  return {
    siteId: 101,
    siteNumber: 'SN-0101',
    siteName: 'Bharat Recycling',
    addressLine1: 'Havnegade 1',
    townOrCity: 'Aarhus',
    country: 'Denmark',
    contactName: 'Asha Patel',
    contactEmail: 'asha@bharat.example',
    contactPhone: '+45 1234 5678',
    operationCodes: ['R13'],
    ...overrides
  }
}

function aSite(overrides = {}) {
  return {
    orsId: '007',
    siteName: 'Denmark PR',
    addressLine1: 'Ejbyvvej 12',
    addressLine2: 'Industrial Park',
    townOrCity: 'Copenhagen',
    country: 'Denmark',
    coordinates: '55.6761, 12.5683',
    contactName: 'John Smith',
    contactEmail: 'john.smith@denmarkpr.com',
    contactPhone: '+23 2489 2862',
    operationCodes: ['R5', 'R13'],
    code1: 'B1030',
    code2: '',
    code3: 'B3011',
    repatriatedLoads: 'Returned to the UK exporter.',
    conditionsOfExport: true,
    isEu: true,
    isOecd: true,
    besEvidence: {
      files: [
        {
          fileId: 'bes-clean',
          filename: 'bes-evidence.pdf',
          scanStatus: 'Clean',
          besEvidenceValidFromDate: '2027-01-01',
          besEvidenceExpiryDate: '2028-12-31'
        }
      ]
    },
    interimSites: [anInterimSite()],
    ...overrides
  }
}

function summaryFor(site) {
  return buildAddOverseasSiteSummary({
    workItem: { id: 'w-1', payload: site === undefined ? {} : { site } }
  })
}

function valuesByKey(rows) {
  return Object.fromEntries(
    rows
      .filter((row) => row.kind === 'lines')
      .map((row) => [row.key, row.values])
  )
}

describe('RA-739: #buildAddOverseasSiteSummary', () => {
  test('renders the site rows in Figma order', () => {
    const { rows } = summaryFor(aSite())

    expect(rows.map((row) => [row.key, row.label])).toEqual(ROW_LABELS)
    expect(valuesByKey(rows)).toEqual({
      'site-name': ['Denmark PR'],
      location: ['Ejbyvvej 12, Industrial Park, Copenhagen, Denmark'],
      'ors-id': ['007'],
      coordinates: ['55.6761, 12.5683'],
      'contact-name': ['John Smith'],
      'contact-email': ['john.smith@denmarkpr.com'],
      'contact-phone': ['+23 2489 2862'],
      'recycling-operation': ['R5, R13'],
      'basel-codes': ['B1030, B3011'],
      'repatriated-loads': ['Returned to the UK exporter.'],
      'conditions-of-export': ['Yes']
    })
  })

  describe('Valid from date', () => {
    const withEffectiveDate = (effectiveDate, stateId = 'approved') =>
      buildAddOverseasSiteSummary({
        workItem: {
          id: 'w-1',
          stateId,
          payload: { site: aSite(), effectiveDate }
        }
      })

    // "Approved" (pending contact) and "Granted".
    test.each(['approved-pending-contact', 'approved'])(
      'is the date the determination recorded, in state %s',
      (stateId) => {
        expect(withEffectiveDate('2027-03-01', stateId).validFrom).toEqual({
          key: 'valid-from',
          label: 'Valid from date',
          value: '1 March 2027'
        })
      }
    )

    // A refusal records the submission date as its effective date.
    test.each([
      'submitted',
      'duly-made',
      'rejected-pending-contact',
      'rejected'
    ])('is absent in state %s, even with a date recorded', (stateId) => {
      expect(withEffectiveDate('2027-03-01', stateId).validFrom).toBeNull()
    })

    test.each([undefined, null, '', 'not a date'])(
      'is absent, not a dash, when an approved case has the date %j',
      (effectiveDate) => {
        expect(withEffectiveDate(effectiveDate).validFrom).toBeNull()
      }
    )

    test('is not one of the site rows', () => {
      const { rows } = withEffectiveDate('2027-03-01')
      expect(rows.map((row) => row.key)).not.toContain('valid-from')
    })
  })

  describe('RA-495: operator-supplied values', () => {
    function suppliedKeys(site) {
      return summaryFor(site)
        .rows.filter((row) => row.supplied)
        .map((row) => row.key)
    }

    test('marks the row of each field the operator supplied', () => {
      expect(
        suppliedKeys(
          aSite({
            suppliedFields: [
              'country',
              'coordinates',
              'operationCodes',
              'conditionsOfExport'
            ]
          })
        )
      ).toEqual([
        'location',
        'coordinates',
        'recycling-operation',
        'conditions-of-export'
      ])
    })

    // RA-667: RA-492 also asks for these when the ORS holds none.
    test('marks the Basel/OECD codes and rejected loads rows the operator supplied', () => {
      const summary = summaryFor(
        aSite({
          code1: 'A1181',
          code2: 'GC030',
          code3: undefined,
          repatriatedLoads: 'Back to the UK.',
          suppliedFields: ['baselCodes', 'rejectedLoadsArrangements']
        })
      )
      expect(
        summary.rows.filter((row) => row.supplied).map((row) => row.key)
      ).toEqual(['basel-codes', 'repatriated-loads'])
      expect(
        summary.rows.find((row) => row.key === 'basel-codes').values
      ).toEqual(['A1181, GC030'])
      expect(
        summary.rows.find((row) => row.key === 'repatriated-loads').values
      ).toEqual(['Back to the UK.'])
    })

    test('marks only the supplied fields', () => {
      expect(suppliedKeys(aSite({ suppliedFields: ['coordinates'] }))).toEqual([
        'coordinates'
      ])
    })

    test.each([
      ['an empty list', []],
      ['no list', undefined],
      ['a list of unknown fields', ['siteName', 'contactName']]
    ])('marks nothing for %s', (_, suppliedFields) => {
      expect(suppliedKeys(aSite({ suppliedFields }))).toEqual([])
    })

    test('does not mark a supplied field with no value', () => {
      expect(
        suppliedKeys(
          aSite({ suppliedFields: ['coordinates'], coordinates: '' })
        )
      ).toEqual([])
    })

    // 3bb.13: the operator backend lists besEvidence when the operator
    // uploaded the site's evidence on the request.
    test('marks the BES evidence row when the operator uploaded the files', () => {
      expect(suppliedKeys(aSite({ suppliedFields: ['besEvidence'] }))).toEqual([
        'bes-evidence'
      ])
    })

    test('does not mark the BES evidence row with no files', () => {
      expect(
        suppliedKeys(
          aSite({ suppliedFields: ['besEvidence'], besEvidence: { files: [] } })
        )
      ).toEqual([])
    })
  })

  test('does not show EU or OECD', () => {
    const labels = summaryFor(aSite()).rows.map((row) => row.label)
    expect(labels).not.toContain('EU country')
    expect(labels).not.toContain('OECD country')
  })

  test.each([
    ['an empty site', {}],
    ['no site', undefined]
  ])('renders every row with the dash for %s', (_, site) => {
    const { rows } = summaryFor(site)

    expect(rows.map((row) => [row.key, row.label])).toEqual(ROW_LABELS)
    for (const values of Object.values(valuesByKey(rows))) {
      expect(values).toEqual([NO_VALUE])
    }
    expect(rows.find((row) => row.key === 'bes-evidence').files).toEqual([])
  })

  test('shows the BES evidence files with their dates and a Clean-only link', () => {
    const site = aSite()
    site.besEvidence.files.push({
      fileId: 'bes-pending',
      filename: 'bes-pending.pdf',
      scanStatus: 'Pending'
    })

    const besRow = summaryFor(site).rows.find(
      (row) => row.key === 'bes-evidence'
    )

    expect(besRow.kind).toBe('files')
    expect(besRow.files).toEqual([
      expect.objectContaining({
        filename: 'bes-evidence.pdf',
        href: '/work-items/w-1/files/bes-clean/download',
        scanStatus: 'Clean',
        validFrom: '1 January 2027',
        validTo: '31 December 2028'
      }),
      expect.objectContaining({
        filename: 'bes-pending.pdf',
        href: null,
        scanStatus: 'Pending',
        validFrom: NO_VALUE,
        validTo: NO_VALUE
      })
    ])
  })

  describe('interim sites', () => {
    test('lists each interim site with a heading and its fields', () => {
      expect(summaryFor(aSite()).interimSites).toEqual([
        {
          siteName: 'Bharat Recycling',
          // The only interim site, so its name alone tells it apart.
          shortAddress: '',
          details: [
            {
              key: 'site-number',
              label: 'Site number',
              values: ['SN-0101']
            },
            {
              key: 'location',
              label: 'Location',
              values: ['Havnegade 1, Aarhus, Denmark']
            },
            {
              key: 'contact-name',
              label: 'Contact name',
              values: ['Asha Patel']
            },
            {
              key: 'contact-email',
              label: 'Contact email',
              values: ['asha@bharat.example']
            },
            {
              key: 'contact-phone',
              label: 'Contact phone number',
              values: ['+45 1234 5678']
            },
            {
              key: 'operation-code',
              label: 'Operation code',
              values: ['R13']
            }
          ]
        }
      ])
    })

    test('shows the dash for an interim site with no details', () => {
      const [interim] = summaryFor(
        aSite({ interimSites: [{ siteId: 1 }] })
      ).interimSites

      expect(interim.siteName).toBe(NO_VALUE)
      expect(interim.shortAddress).toBe('')
      for (const detail of interim.details) {
        expect(detail.values).toEqual([NO_VALUE])
      }
    })

    test('leaves out withdrawn interim sites', () => {
      const site = aSite({
        interimSites: [
          anInterimSite(),
          anInterimSite({
            siteName: 'Withdrawn Hub',
            removedAt: '2027-01-05T10:00:00Z'
          })
        ]
      })

      expect(
        summaryFor(site).interimSites.map((interim) => interim.siteName)
      ).toEqual(['Bharat Recycling'])
    })

    test.each([
      ['interimSites is absent', { interimSites: undefined }],
      ['interimSites is empty', { interimSites: [] }],
      [
        'every interim site is withdrawn',
        {
          interimSites: [anInterimSite({ removedAt: '2027-01-05T10:00:00Z' })]
        }
      ]
    ])('has no interim sites when %s', (_, overrides) => {
      expect(summaryFor(aSite(overrides)).interimSites).toEqual([])
    })

    test('has no interim sites when there is no site', () => {
      expect(summaryFor(undefined).interimSites).toEqual([])
    })

    // RA-667: what the add does to the ORS's interim sites, tagged as the
    // ORS update's summary tags it.
    describe('with interim site changes', () => {
      const lille = anInterimSite({
        siteId: 102,
        siteNumber: 'SN-0102',
        siteName: 'Lille Hub'
      })
      const site = aSite({
        interimSites: [anInterimSite(), lille],
        interimSiteChanges: [
          {
            changeId: 'c1',
            action: 'change',
            interimSiteId: 101,
            previous: anInterimSite(),
            proposed: { ...anInterimSite(), siteName: 'Bharat Hub' }
          },
          { changeId: 'c2', action: 'remove', interimSiteId: 102 },
          {
            changeId: 'c3',
            action: 'add',
            proposed: anInterimSite({
              siteId: undefined,
              siteNumber: undefined,
              siteName: 'Marseille Hub'
            })
          }
        ]
      })

      test('a changed site shows its requested details, tagged Changed', () => {
        const [changed] = summaryFor(site).interimSites
        expect(changed.siteName).toBe('Bharat Hub')
        expect(changed.tag).toEqual({
          text: 'Changed',
          classes: 'govuk-tag--blue'
        })
        expect(changed.details[0].values).toEqual(['SN-0101'])
      })

      test('a removed site is tagged Removed', () => {
        const [, removed] = summaryFor(site).interimSites
        expect(removed.siteName).toBe('Lille Hub')
        expect(removed.tag).toEqual({
          text: 'Removed',
          classes: 'govuk-tag--red'
        })
      })

      test('an added site the operator removed in a query response is not listed', () => {
        const removed = aSite({
          interimSiteChanges: [
            {
              changeId: 'c9',
              action: 'add',
              removedInQueryResponse: 'round-1',
              proposed: anInterimSite({ siteName: 'Nice Hub' })
            }
          ]
        })
        expect(
          summaryFor(removed).interimSites.map((s) => s.siteName)
        ).not.toContain('Nice Hub')
      })

      test('an added site follows, with Site number "-" until the grant numbers it', () => {
        const interimSites = summaryFor(site).interimSites
        expect(interimSites).toHaveLength(3)
        const added = interimSites[2]
        expect(added.siteName).toBe('Marseille Hub')
        expect(added.tag).toEqual({
          text: 'New interim site',
          classes: 'govuk-tag--purple'
        })
        expect(added.details[0]).toEqual({
          key: 'site-number',
          label: 'Site number',
          values: [NO_VALUE]
        })
      })

      test('an added site shows the number the grant gave it once there is one', () => {
        const granted = aSite({
          interimSiteChanges: [
            {
              changeId: 'c3',
              action: 'add',
              interimSiteId: 902599,
              interimSiteNumber: '003',
              proposed: anInterimSite({
                siteId: undefined,
                siteNumber: undefined,
                siteName: 'Marseille Hub'
              })
            }
          ]
        })

        const added = summaryFor(granted).interimSites.at(-1)

        expect(added.siteName).toBe('Marseille Hub')
        expect(added.details[0]).toEqual({
          key: 'site-number',
          label: 'Site number',
          values: ['003']
        })
      })

      test('an unchanged site has no tag', () => {
        const unchanged = summaryFor(
          aSite({
            interimSiteChanges: [
              { changeId: 'c3', action: 'add', proposed: anInterimSite() }
            ]
          })
        ).interimSites[0]
        expect(unchanged.tag).toBeUndefined()
      })
    })
  })
})
