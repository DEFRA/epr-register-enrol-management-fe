import { describe, expect, test } from 'vitest'

import { buildUpdateOverseasSiteSummary } from './application-summary.js'

const NO_VALUE = '-'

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

function interimDetails(site) {
  const { siteId, siteNumber, removedAt, ...details } = site
  return details
}

function aSite(overrides = {}) {
  return {
    siteId: 902501,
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
    chargePence: 0,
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
    previous: {
      siteName: 'Denmark PR',
      addressLine1: 'Ejbyvvej 12',
      addressLine2: 'Industrial Park',
      townOrCity: 'Copenhagen',
      contactName: 'John Smith',
      contactEmail: 'john.smith@denmarkpr.com',
      contactPhone: '+23 2489 2862',
      repatriatedLoads: 'Returned to the UK exporter.'
    },
    // As the operator backend sends it (`WhenWritingNull`): the cleared
    // address line 2 is absent, not null.
    proposed: {
      siteName: 'Denmark PR North',
      addressLine1: 'Ejbyvvej 12',
      townOrCity: 'Copenhagen',
      contactName: 'Jane Doe',
      contactEmail: 'john.smith@denmarkpr.com',
      contactPhone: '+23 2489 2862',
      repatriatedLoads: 'Returned to the UK exporter.'
    },
    interimSiteChanges: [],
    ...overrides
  }
}

function summaryFor(site, extra = {}) {
  return buildUpdateOverseasSiteSummary({
    workItem: {
      id: 'w-1',
      payload: { accreditationYear: 2026, ...extra, site }
    }
  })
}

function rowsByKey(summary) {
  return Object.fromEntries(
    summary.groups.flatMap((group) => group.rows).map((row) => [row.key, row])
  )
}

describe('buildUpdateOverseasSiteSummary (RA-782)', () => {
  test('introduces the change with the ORS id and accreditation year', () => {
    expect(summaryFor(aSite()).intro).toBe(
      'The operator wants to change the details of ORS 007, which is on their 2026 accreditation. Each changed detail is marked.'
    )
  })

  test('introduces the change with a dash and no year when they are missing', () => {
    const summary = buildUpdateOverseasSiteSummary({
      workItem: { payload: { site: { orsId: ' ' } } }
    })
    expect(summary.intro).toBe(
      `The operator wants to change the details of ORS ${NO_VALUE}, which is on their accreditation. Each changed detail is marked.`
    )
  })

  test('groups the rows as the design does, with add-ORS labels', () => {
    const summary = summaryFor(aSite())
    expect(
      summary.groups.map((group) => [
        group.key,
        group.title,
        group.rows.map((row) => row.label)
      ])
    ).toEqual([
      [
        'site-details',
        'Site details',
        ['ORS ID', 'Site name', 'Location', 'Coordinates']
      ],
      [
        'contact-details',
        'Contact details',
        ['Contact name', 'Contact email', 'Contact phone number']
      ],
      [
        'operations',
        'Operations',
        [
          'Operation code',
          'Basel/OECD codes',
          'Arrangements for rejected or returned loads',
          'Conditions of export'
        ]
      ]
    ])
  })

  test('compares the editable details, previous against proposed, and marks each change', () => {
    const rows = rowsByKey(summaryFor(aSite()))

    expect(rows['site-name']).toEqual({
      key: 'site-name',
      label: 'Site name',
      current: ['Denmark PR'],
      requested: ['Denmark PR North'],
      changed: true
    })
    // A cleared address line 2 stays cleared; the country is the site's.
    expect(rows.location.current).toEqual([
      'Ejbyvvej 12, Industrial Park, Copenhagen, Denmark'
    ])
    expect(rows.location.requested).toEqual([
      'Ejbyvvej 12, Copenhagen, Denmark'
    ])
    expect(rows.location.changed).toBe(true)
    expect(rows['contact-name'].changed).toBe(true)
    expect(rows['contact-email'].changed).toBe(false)
    expect(rows['repatriated-loads'].changed).toBe(false)
  })

  test('shows a cleared optional detail, absent from proposed, as cleared rather than as the current value', () => {
    const { contactPhone, ...proposed } = aSite().proposed
    const rows = rowsByKey(summaryFor(aSite({ proposed })))

    expect(Object.hasOwn(proposed, 'contactPhone')).toBe(false)
    expect(rows['contact-phone']).toMatchObject({
      current: ['+23 2489 2862'],
      requested: [NO_VALUE],
      changed: true
    })
  })

  test('shows a detail absent from previous as empty, not as the site has it now', () => {
    const { addressLine2, ...previous } = aSite().previous
    const rows = rowsByKey(
      summaryFor(aSite({ previous, proposed: aSite().previous }))
    )

    expect(rows.location).toMatchObject({
      current: ['Ejbyvvej 12, Copenhagen, Denmark'],
      requested: ['Ejbyvvej 12, Industrial Park, Copenhagen, Denmark'],
      changed: true
    })
  })

  test('shows the locked details unchanged from the site', () => {
    const rows = rowsByKey(summaryFor(aSite()))

    expect(rows['ors-id']).toMatchObject({
      current: ['007'],
      requested: ['007'],
      changed: false
    })
    expect(rows.coordinates.requested).toEqual(['55.6761, 12.5683'])
    expect(rows['recycling-operation'].requested).toEqual(['R5, R13'])
    expect(rows['basel-codes'].requested).toEqual(['B1030, B3011'])
    expect(rows['conditions-of-export']).toMatchObject({
      current: ['Yes'],
      requested: ['Yes'],
      changed: false
    })
  })

  describe('values the update adds to an ORS that held none (RA-935)', () => {
    // As the operator backend sends it: the site holds none, `proposed`
    // carries the added values, `previous` has no key for them.
    const blankSite = (proposedExtra = {}) => {
      const site = aSite({
        operationCodes: [],
        code1: null,
        code2: null,
        code3: null,
        conditionsOfExport: null
      })
      return { ...site, proposed: { ...site.proposed, ...proposedExtra } }
    }

    test('marks added Basel/OECD codes as changed, from blank', () => {
      const rows = rowsByKey(
        summaryFor(blankSite({ code1: 'B1010', code2: 'B1020' }))
      )

      expect(rows['basel-codes']).toEqual({
        key: 'basel-codes',
        label: 'Basel/OECD codes',
        current: [NO_VALUE],
        requested: ['B1010, B1020'],
        changed: true
      })
    })

    test('marks added recycling operations and conditions of export as changed, from blank', () => {
      const rows = rowsByKey(
        summaryFor(
          blankSite({ operationCodes: ['R3', 'R4'], conditionsOfExport: false })
        )
      )

      expect(rows['recycling-operation']).toMatchObject({
        current: [NO_VALUE],
        requested: ['R3, R4'],
        changed: true
      })
      expect(rows['conditions-of-export']).toMatchObject({
        current: [NO_VALUE],
        requested: ['No'],
        changed: true
      })
    })

    test('leaves a value the update does not add as the site has it, unchanged', () => {
      const site = aSite({ code1: null, code2: null, code3: null })
      const rows = rowsByKey(
        summaryFor({
          ...site,
          proposed: { ...site.proposed, code1: 'B1010' }
        })
      )

      expect(rows['basel-codes'].changed).toBe(true)
      expect(rows['recycling-operation']).toMatchObject({
        current: ['R5, R13'],
        requested: ['R5, R13'],
        changed: false
      })
      expect(rows['conditions-of-export']).toMatchObject({
        current: ['Yes'],
        requested: ['Yes'],
        changed: false
      })
    })

    test('shows a value still missing as the dash on both sides, unchanged', () => {
      const rows = rowsByKey(summaryFor(blankSite()))

      expect(rows['basel-codes']).toMatchObject({
        current: [NO_VALUE],
        requested: [NO_VALUE],
        changed: false
      })
    })
  })

  test('falls back to the site when there is no previous or proposed, and shows the dash for a gap', () => {
    const rows = rowsByKey(
      summaryFor(
        aSite({ previous: null, proposed: undefined, contactPhone: null })
      )
    )
    expect(rows['site-name']).toMatchObject({
      current: ['Denmark PR'],
      requested: ['Denmark PR'],
      changed: false
    })
    expect(rows['contact-phone']).toMatchObject({
      current: [NO_VALUE],
      requested: [NO_VALUE],
      changed: false
    })
  })

  test("lists the ORS's BES files then the added ones, marked new and downloadable when clean", () => {
    const summary = summaryFor(
      aSite({
        addedBesEvidence: {
          files: [
            { fileId: 'bes-new', filename: 'new.pdf', scanStatus: 'Clean' },
            { fileId: 'bes-new-2', filename: 'pending.pdf' }
          ]
        }
      })
    )
    expect(
      summary.besEvidence.files.map(({ filename, href, isNew }) => ({
        filename,
        href,
        isNew
      }))
    ).toEqual([
      {
        filename: 'bes-evidence.pdf',
        href: '/work-items/w-1/files/bes-clean/download',
        isNew: false
      },
      {
        filename: 'new.pdf',
        href: '/work-items/w-1/files/bes-new/download',
        isNew: true
      },
      { filename: 'pending.pdf', href: null, isNew: true }
    ])
    expect(summary.besEvidence.files[0].validFrom).toBe('1 January 2027')
    expect(summary.besEvidence.files[0].validTo).toBe('31 December 2028')
  })

  test('has no BES files when neither list has any', () => {
    const summary = summaryFor(
      aSite({ besEvidence: null, addedBesEvidence: { files: 'none' } })
    )
    expect(summary.besEvidence.files).toEqual([])
  })

  describe('interim sites', () => {
    test('shows an unchanged active interim site as No changes, closed, with a compare table', () => {
      const [interim] = summaryFor(aSite()).interimSites
      expect(interim).toMatchObject({
        number: 1,
        siteName: 'Bharat Recycling',
        kind: 'unchanged',
        tag: 'No changes',
        tagClass: 'govuk-tag--grey',
        open: false,
        note: null,
        details: null
      })
      expect(interim.rows.every((row) => !row.changed)).toBe(true)
      expect(interim.rows.map((row) => row.key)).toEqual([
        'site-name',
        'site-number',
        'location',
        'contact-name',
        'contact-email',
        'contact-phone',
        'operation-code'
      ])
    })

    test('compares a changed interim site, open, with each change marked', () => {
      const existing = anInterimSite()
      const [interim] = summaryFor(
        aSite({
          interimSiteChanges: [
            {
              changeId: 'c-1',
              action: 'change',
              interimSiteId: 101,
              previous: interimDetails(existing),
              proposed: {
                ...interimDetails(existing),
                contactName: 'Lucía Martín'
              }
            }
          ]
        })
      ).interimSites
      expect(interim).toMatchObject({
        kind: 'changed',
        tag: 'Changed',
        tagClass: 'govuk-tag--blue',
        open: true
      })
      const contact = interim.rows.find((row) => row.key === 'contact-name')
      expect(contact).toMatchObject({
        current: ['Asha Patel'],
        requested: ['Lucía Martín'],
        changed: true
      })
      // The site number is the interim site's own, on both sides.
      expect(
        interim.rows.find((row) => row.key === 'site-number')
      ).toMatchObject({
        current: ['SN-0101'],
        changed: false
      })
    })

    test('marks an interim site whose only change is its name as changed, with the old name', () => {
      const existing = anInterimSite()
      const [interim] = summaryFor(
        aSite({
          interimSiteChanges: [
            {
              action: 'change',
              interimSiteId: 101,
              previous: interimDetails(existing),
              proposed: {
                ...interimDetails(existing),
                siteName: 'Bharat Port Hub'
              }
            }
          ]
        })
      ).interimSites
      expect(interim).toMatchObject({
        kind: 'changed',
        siteName: 'Bharat Port Hub'
      })
      expect(interim.rows.find((row) => row.key === 'site-name')).toMatchObject(
        {
          current: ['Bharat Recycling'],
          requested: ['Bharat Port Hub'],
          changed: true
        }
      )
    })

    test('shows a cleared optional interim detail, absent from proposed, as cleared', () => {
      const existing = anInterimSite({
        addressLine2: 'Unit 4',
        stateOrRegion: 'Midtjylland',
        postcode: '8000'
      })
      const { addressLine2, stateOrRegion, postcode, ...proposed } =
        interimDetails(existing)
      const [interim] = summaryFor(
        aSite({
          interimSites: [existing],
          interimSiteChanges: [
            {
              action: 'change',
              interimSiteId: 101,
              previous: interimDetails(existing),
              proposed
            }
          ]
        })
      ).interimSites

      expect(Object.hasOwn(proposed, 'postcode')).toBe(false)
      expect(interim.kind).toBe('changed')
      expect(interim.rows.find((row) => row.key === 'location')).toMatchObject({
        current: ['Havnegade 1, Unit 4, Aarhus, Midtjylland, 8000, Denmark'],
        requested: ['Havnegade 1, Aarhus, Denmark'],
        changed: true
      })
      // The site number is not a detail: it is the interim site's.
      expect(
        interim.rows.find((row) => row.key === 'site-number').requested
      ).toEqual(['SN-0101'])
    })

    test('shows a removed interim site as its previous details have it, not as it stands', () => {
      const existing = anInterimSite({ addressLine2: 'Unit 4' })
      const { addressLine2, ...previous } = interimDetails(existing)
      const [interim] = summaryFor(
        aSite({
          interimSites: [existing],
          interimSiteChanges: [
            { action: 'remove', interimSiteId: 101, previous }
          ]
        })
      ).interimSites

      expect(interim.details.find((d) => d.key === 'location').values).toEqual([
        'Havnegade 1, Aarhus, Denmark'
      ])
      expect(
        interim.details.find((d) => d.key === 'site-number').values
      ).toEqual(['SN-0101'])
    })

    test('reads the interim site as it stands when a change carries no details', () => {
      const [interim] = summaryFor(
        aSite({
          interimSiteChanges: [{ action: 'change', interimSiteId: 101 }]
        })
      ).interimSites
      expect(interim.kind).toBe('unchanged')
    })

    test('reads the pre-RA-603 single interim site when there is no list', () => {
      const [interim] = summaryFor(
        aSite({ interimSites: [], interimSite: anInterimSite() })
      ).interimSites
      expect(interim).toMatchObject({ siteName: 'Bharat Recycling' })
    })

    test('shows a change that changes nothing as No changes', () => {
      const existing = anInterimSite()
      const [interim] = summaryFor(
        aSite({
          interimSiteChanges: [
            {
              action: 'change',
              interimSiteId: '101',
              previous: interimDetails(existing),
              proposed: interimDetails(existing)
            }
          ]
        })
      ).interimSites
      expect(interim.kind).toBe('unchanged')
    })

    test('lists a removed interim site, open, with a note and its details', () => {
      const [interim] = summaryFor(
        aSite({
          interimSiteChanges: [
            {
              action: 'remove',
              interimSiteId: 101,
              previous: interimDetails(anInterimSite())
            }
          ]
        })
      ).interimSites
      expect(interim).toMatchObject({
        number: 1,
        siteName: 'Bharat Recycling',
        kind: 'removed',
        tag: 'Removed',
        tagClass: 'govuk-tag--red',
        note: 'The operator wants to remove this interim site.',
        open: true,
        rows: null
      })
      expect(interim.details.find((d) => d.key === 'location').values).toEqual([
        'Havnegade 1, Aarhus, Denmark'
      ])
    })

    test('lists an added interim site after the existing ones, open, with no site number', () => {
      const summary = summaryFor(
        aSite({
          interimSiteChanges: [
            {
              action: 'add',
              proposed: {
                siteName: 'Exampletown transfer station',
                country: 'Spain',
                addressLine1: '1 Example Street',
                townOrCity: 'Exampletown',
                contactName: 'Pat Example',
                contactEmail: 'pat@example.com',
                contactPhone: '+44 20 7946 0000',
                operationCodes: ['R13']
              }
            }
          ]
        })
      )
      expect(summary.interimSites.map((site) => site.kind)).toEqual([
        'unchanged',
        'added'
      ])
      const added = summary.interimSites[1]
      expect(added).toMatchObject({
        number: 2,
        siteName: 'Exampletown transfer station',
        tag: 'New interim site',
        tagClass: 'govuk-tag--purple',
        note: 'This interim site is new. There is no previous version to compare it with.',
        open: true
      })
      expect(added.details[0]).toEqual({
        key: 'site-number',
        label: 'Site number',
        values: [NO_VALUE]
      })
    })

    test('leaves out a withdrawn interim site but still shows a change to one no longer listed', () => {
      const summary = summaryFor(
        aSite({
          interimSites: [
            anInterimSite({ siteId: 102, removedAt: '2027-01-05T10:00:00Z' }),
            null
          ],
          interimSiteChanges: [
            null,
            {
              action: 'remove',
              interimSiteId: 555,
              previous: { siteName: 'Gone Yard' }
            },
            { action: 'add', proposed: null }
          ]
        })
      )
      expect(
        summary.interimSites.map(({ siteName, kind }) => [siteName, kind])
      ).toEqual([
        ['Gone Yard', 'removed'],
        [NO_VALUE, 'added']
      ])
    })

    test('shows no interim sites when there are none', () => {
      expect(
        summaryFor(aSite({ interimSites: undefined, interimSiteChanges: null }))
          .interimSites
      ).toEqual([])
    })

    test('reads an interim site with no id as unchanged, and leaves out a change with no id', () => {
      const sections = summaryFor(
        aSite({
          interimSites: [anInterimSite({ siteId: null })],
          interimSiteChanges: [
            { action: 'change', interimSiteId: null },
            { action: 'remove' }
          ]
        })
      ).interimSites
      expect(sections).toHaveLength(1)
      expect(sections[0].kind).toBe('unchanged')
    })
  })

  test('copes with a work item without a payload', () => {
    const summary = buildUpdateOverseasSiteSummary({ workItem: undefined })
    expect(summary.besEvidence.files).toEqual([])
    expect(summary.interimSites).toEqual([])
  })
})

describe('buildUpdateOverseasSiteSummary: a registered ORS (RA-683)', () => {
  const registered = (overrides = {}) =>
    aSite({
      selected: false,
      previous: {
        siteName: 'Denmark PR',
        addressLine1: 'Ejbyvvej 12',
        townOrCity: 'Copenhagen',
        country: 'Denmark',
        coordinates: '55.6761, 12.5683',
        contactName: 'John Smith',
        contactEmail: 'john.smith@denmarkpr.com',
        contactPhone: '+23 2489 2862',
        operationCodes: ['R5', 'R13']
      },
      proposed: {
        siteName: 'Denmark PR',
        addressLine1: 'Ejbyvvej 12',
        townOrCity: 'Copenhagen',
        stateOrRegion: 'Sjælland',
        postcode: '2100',
        country: 'Sweden',
        coordinates: '59.3293, 18.0686',
        contactName: 'John Smith',
        contactEmail: 'john.smith@denmarkpr.com',
        contactPhone: '+23 2489 2862',
        operationCodes: ['R3']
      },
      ...overrides
    })

  test('uses the registered ORS intro', () => {
    expect(summaryFor(registered()).intro).toBe(
      'The operator wants to change the details of registered ORS 007. Each changed detail is marked.'
    )
  })

  test('marks the country, coordinates and recycling operations as changed too', () => {
    const rows = rowsByKey(summaryFor(registered()))

    expect(rows.location.changed).toBe(true)
    expect(rows.location.requested.join(' ')).toContain('Sweden')
    expect(rows.coordinates.changed).toBe(true)
    expect(rows.coordinates.requested).toEqual(['59.3293, 18.0686'])
    expect(rows['recycling-operation'].changed).toBe(true)
    expect(rows['recycling-operation'].requested).toEqual(['R3'])
    expect(rows['site-name'].changed).toBe(false)
  })

  test('leaves out rejected loads, BES evidence and interim sites', () => {
    const summary = summaryFor(registered())

    expect(rowsByKey(summary)['repatriated-loads']).toBeUndefined()
    expect(summary.besEvidence).toBeNull()
    expect(summary.interimSites).toEqual([])
  })

  test("with no previous, shows the site's recycling operations as the current version (RA-935)", () => {
    const rows = rowsByKey(summaryFor(registered({ previous: null })))

    expect(rows['recycling-operation']).toMatchObject({
      current: ['R5, R13'],
      requested: ['R3'],
      changed: true
    })
  })

  test('an approved ORS still keeps its country and coordinates locked', () => {
    const rows = rowsByKey(summaryFor(aSite({ selected: true })))

    expect(rows.coordinates.changed).toBe(false)
    expect(rows['repatriated-loads']).toBeDefined()
  })
})

// RA-856: the operator's response to a query is shown beside the update.
describe('operator response (RA-856)', () => {
  const response = {
    responderContactDetails: { fullName: 'Ola Nowak' },
    siteChanges: { siteName: { from: 'Old Name', to: 'New Name' } }
  }

  test.each([true, false])(
    'is built from the latest query response (selected %s)',
    (selected) => {
      const summary = buildUpdateOverseasSiteSummary({
        workItem: {
          id: 'wi-1',
          payload: {
            site: aSite({ selected }),
            latestQueryResponse: response
          }
        }
      })

      expect(summary.operatorResponse.submittedBy).toBe('Ola Nowak')
      expect(summary.operatorResponse.changes).toEqual([
        expect.objectContaining({ key: 'siteName', newValue: 'New Name' })
      ])
    }
  )

  test('is null before the operator has responded', () => {
    expect(summaryFor(aSite()).operatorResponse).toBeNull()
  })
})
