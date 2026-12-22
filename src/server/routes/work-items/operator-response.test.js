import { describe, expect, test } from 'vitest'

import {
  buildOperatorResponse,
  findOperatorResponse,
  operatorResponseBesFiles
} from './operator-response.js'

const LATEST = {
  respondedAt: '2027-03-02T10:30:00Z',
  submittedAt: '2027-03-02T10:29:00Z',
  responderContactDetails: {
    fullName: 'Olly Operator',
    email: 'olly@example.com',
    role: 'Director'
  },
  siteChanges: {
    siteName: { from: 'Old Name', to: 'New Name' },
    contactEmail: { from: null, to: 'new@example.com' },
    rejectedLoadsArrangements: { from: 'A', to: 'B' }
  },
  interimSiteChanges: [
    {
      siteId: 1,
      siteNumber: '002',
      changes: { postcode: { from: 'AA1', to: 'BB2' } }
    },
    { siteId: 2, siteNumber: '003', changes: {} }
  ],
  besEvidenceFiles: [{ fileId: 'f-1', filename: 'bes.pdf', s3Key: 'k' }]
}

const workItem = (latestQueryResponse) => ({
  id: 'wi-1',
  payload: {
    site: {
      interimSites: [{ siteId: 1, siteNumber: '002', siteName: 'Interim One' }]
    },
    ...(latestQueryResponse ? { latestQueryResponse } : {})
  }
})

describe('findOperatorResponse', () => {
  test('reads the latest response from the payload', () => {
    expect(findOperatorResponse(workItem(LATEST))).toBe(LATEST)
  })

  test('is null when there is none', () => {
    expect(findOperatorResponse(workItem())).toBeNull()
    expect(findOperatorResponse(undefined)).toBeNull()
  })
})

describe('buildOperatorResponse', () => {
  test('is null when the operator has not responded', () => {
    expect(buildOperatorResponse({ workItem: workItem() })).toBeNull()
  })

  test('shows old -> new for ORS and interim-site changes, and who responded', () => {
    const response = buildOperatorResponse({ workItem: workItem(LATEST) })

    expect(response.submittedBy).toBe('Olly Operator, Director')
    expect(response.changes).toEqual([
      {
        key: 'siteName',
        label: 'ORS name',
        oldValue: 'Old Name',
        newValue: 'New Name'
      },
      {
        key: 'contactEmail',
        label: 'Contact email',
        oldValue: expect.any(String),
        newValue: 'new@example.com'
      },
      {
        key: 'rejectedLoadsArrangements',
        label: 'Arrangements for rejected or returned loads',
        oldValue: 'A',
        newValue: 'B'
      }
    ])
    // An interim site with no changes is left out; one with changes is named.
    expect(response.interimSites).toEqual([
      {
        siteNumber: '002',
        isNew: false,
        siteName: 'Interim One',
        changes: [
          {
            key: 'postcode',
            label: 'Postcode',
            oldValue: 'AA1',
            newValue: 'BB2'
          }
        ]
      }
    ])
  })

  test('names an interim site the request adds by its add change (RA-667)', () => {
    const response = buildOperatorResponse({
      workItem: {
        id: 'wi-1',
        payload: {
          site: {
            interimSiteChanges: [
              { changeId: 'c-1', action: 'add', proposed: { siteName: 'Hub' } }
            ]
          },
          latestQueryResponse: {
            interimSiteChanges: [
              {
                changeId: 'c-1',
                changes: { siteName: { from: 'Hb', to: 'Hub' } }
              }
            ]
          }
        }
      }
    })

    expect(response.interimSites).toEqual([
      {
        siteNumber: null,
        isNew: true,
        siteName: 'Hub',
        changes: [
          {
            key: 'siteName',
            label: 'ORS name',
            oldValue: 'Hb',
            newValue: 'Hub'
          }
        ]
      }
    ])
  })

  test('names an interim site the request changes by its requested name (RA-667)', () => {
    const response = buildOperatorResponse({
      workItem: {
        id: 'wi-1',
        payload: {
          site: {
            interimSites: [
              { siteId: 1, siteNumber: '002', siteName: 'Interim One' }
            ],
            interimSiteChanges: [
              {
                changeId: 'c-1',
                action: 'change',
                interimSiteId: 1,
                proposed: { siteName: 'Interim Renamed' }
              }
            ]
          },
          latestQueryResponse: {
            interimSiteChanges: [
              {
                siteId: 1,
                siteNumber: '002',
                changes: { postcode: { from: 'AA1', to: 'BB2' } }
              }
            ]
          }
        }
      }
    })

    expect(response.interimSites).toEqual([
      expect.objectContaining({
        siteNumber: '002',
        isNew: false,
        siteName: 'Interim Renamed'
      })
    ])
  })

  test('links the new BES files for download from the work item', () => {
    const response = buildOperatorResponse({ workItem: workItem(LATEST) })

    expect(response.besFiles[0]).toMatchObject({
      filename: 'bes.pdf',
      href: '/work-items/wi-1/files/f-1/download'
    })
  })

  test('falls back to the recorded time when no submitter or time is named', () => {
    const response = buildOperatorResponse({
      workItem: workItem({ siteChanges: { siteName: { from: 'A', to: 'B' } } })
    })

    expect(response.submittedBy).toBe('-')
  })
})

describe('buildOperatorResponse change shapes', () => {
  test('reads { from, to } pairs and bare values', () => {
    const view = buildOperatorResponse({
      workItem: workItem({
        siteChanges: {
          postcode: { from: 'A', to: 'B' },
          contactName: 'Plain'
        }
      })
    })
    expect(view.changes).toEqual([
      expect.objectContaining({
        key: 'postcode',
        oldValue: 'A',
        newValue: 'B'
      }),
      expect.objectContaining({
        key: 'contactName',
        oldValue: null,
        newValue: 'Plain'
      })
    ])
  })

  test('labels the values added to an approved ORS, codes as a list and conditions of export as Yes or No (RA-935)', () => {
    const view = buildOperatorResponse({
      workItem: workItem({
        siteChanges: {
          baselCodes: { from: null, to: 'B1010,B1020' },
          operationCodes: { from: null, to: 'R3,R4' },
          conditionsOfExport: { from: null, to: 'true' }
        }
      })
    })
    expect(view.changes).toEqual([
      {
        key: 'baselCodes',
        label: 'Basel/OECD codes',
        oldValue: '-',
        newValue: 'B1010, B1020'
      },
      {
        key: 'operationCodes',
        label: 'Recycling operations',
        oldValue: '-',
        newValue: 'R3, R4'
      },
      {
        key: 'conditionsOfExport',
        label: 'Conditions of export',
        oldValue: '-',
        newValue: 'Yes'
      }
    ])
  })

  test('shows conditions of export of "false" as No', () => {
    const view = buildOperatorResponse({
      workItem: workItem({
        siteChanges: { conditionsOfExport: { from: 'true', to: 'false' } }
      })
    })
    expect(view.changes).toEqual([
      expect.objectContaining({ oldValue: 'Yes', newValue: 'No' })
    ])
  })
})

describe('operatorResponseBesFiles', () => {
  test('lists the new files, treated as scanned clean', () => {
    const files = operatorResponseBesFiles(workItem(LATEST))

    expect(files.map((f) => f.fileId)).toEqual(['f-1'])
    expect(files[0].scanStatus).toBe('Clean')
    expect(operatorResponseBesFiles(workItem())).toEqual([])
    expect(operatorResponseBesFiles(undefined)).toEqual([])
  })
})

describe('interim sites added and removed in the response (AC02B)', () => {
  const response = {
    ...LATEST,
    addedInterimSites: [
      {
        changeId: 'c-1',
        details: {
          siteName: 'Ghent Yard',
          country: 'Belgium',
          operationCodes: ['R12', 'R13']
        }
      }
    ],
    removedInterimSites: [
      { siteId: 1, siteNumber: '002', changeId: null },
      { siteId: null, siteNumber: null, changeId: 'c-2' }
    ]
  }
  const item = {
    id: 'wi-1',
    payload: {
      site: {
        interimSites: [
          { siteId: 1, siteNumber: '002', siteName: 'Interim One' }
        ],
        interimSiteChanges: [
          {
            action: 'add',
            changeId: 'c-2',
            proposed: { siteName: 'Held Addition' }
          }
        ]
      },
      latestQueryResponse: response
    }
  }

  test('lists the added interim sites with country and operations', () => {
    const built = buildOperatorResponse({ workItem: item })

    expect(built.addedInterimSites).toEqual([
      { key: 'c-1', line: 'Ghent Yard, Belgium, R12, R13' }
    ])
  })

  test('names the removed interim sites from the ORS or the addition taken back', () => {
    const built = buildOperatorResponse({ workItem: item })

    expect(built.removedInterimSites).toEqual([
      { key: '002', siteNumber: '002', line: 'Interim One' },
      { key: 'c-2', siteNumber: null, line: 'Held Addition' }
    ])
  })

  test('has none when the response adds or removes nothing', () => {
    const built = buildOperatorResponse({ workItem: workItem(LATEST) })

    expect(built.addedInterimSites).toEqual([])
    expect(built.removedInterimSites).toEqual([])
  })
})
