import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import {
  clearWorkItemRegistry,
  registerWorkItemType
} from '#/server/work-items/core/registry.js'
import { withdrawOverseasSiteType } from '#/server/work-items/withdraw-overseas-site/module.js'

import { buildWithdrawOverseasSiteSummary } from './application-summary.js'

// RA-812: the date row is labelled as the type labels it.
beforeAll(() => registerWorkItemType(withdrawOverseasSiteType))
afterAll(() => clearWorkItemRegistry())

function aWorkItem({ stateId = 'submitted', payload = {} } = {}) {
  return {
    id: 'w-1',
    typeId: 'withdraw-overseas-site',
    stateId,
    payload: {
      accreditationYear: 2026,
      site: {
        orsId: '007',
        siteName: 'Denmark PR',
        addressLine1: 'Ejbyvvej 12',
        townOrCity: 'Copenhagen',
        country: 'Denmark',
        contactName: 'John Smith',
        interimSites: [
          {
            siteId: 101,
            siteName: 'Bharat Recycling',
            addressLine1: 'Havnegade 1',
            townOrCity: 'Aarhus',
            country: 'Denmark'
          }
        ]
      },
      ...payload
    }
  }
}

function valuesOf(summary, key) {
  return summary.rows.find((row) => row.key === key)?.values
}

describe('RA-813 AC2: ORS withdrawal application summary', () => {
  test('says which ORS is being withdrawn from which accreditation year', () => {
    const summary = buildWithdrawOverseasSiteSummary({
      workItem: aWorkItem()
    })

    expect(summary.intro).toBe(
      'The operator wants to withdraw ORS 007 from their 2026 accreditation.'
    )
  })

  test('shows the ORS details read-only, with a dash for a missing value', () => {
    const summary = buildWithdrawOverseasSiteSummary({
      workItem: aWorkItem()
    })

    expect(valuesOf(summary, 'site-name')).toEqual(['Denmark PR'])
    expect(valuesOf(summary, 'contact-name')).toEqual(['John Smith'])
    expect(valuesOf(summary, 'coordinates')).toEqual(['-'])
    expect(summary.rows.at(-1)).toMatchObject({
      key: 'bes-evidence',
      kind: 'files',
      files: []
    })
  })

  test('lists the interim sites with a notice that approval removes them all', () => {
    const summary = buildWithdrawOverseasSiteSummary({
      workItem: aWorkItem()
    })

    expect(summary.interimSites).toHaveLength(1)
    expect(summary.interimSites[0].siteName).toBe('Bharat Recycling')
    expect(summary.interimSitesNotice).toContain('all of its interim sites')
  })

  // RA-667: active means not removed: an interim site the operator removed
  // is not one the withdrawal takes with the ORS.
  test('lists only the active interim sites, not one the operator removed', () => {
    const workItem = aWorkItem()
    workItem.payload.site.interimSites.push({
      siteId: 102,
      siteName: 'Removed Hub',
      addressLine1: 'Kajgade 2',
      townOrCity: 'Odense',
      country: 'Denmark',
      removedAt: '2026-02-01T00:00:00Z'
    })

    const summary = buildWithdrawOverseasSiteSummary({ workItem })

    expect(summary.interimSites.map((site) => site.siteName)).toEqual([
      'Bharat Recycling'
    ])
  })

  test('has no interim sites section or notice without interim sites', () => {
    const workItem = aWorkItem()
    workItem.payload.site.interimSites = []

    const summary = buildWithdrawOverseasSiteSummary({ workItem })

    expect(summary.interimSites).toEqual([])
    expect(summary.interimSitesNotice).toBeNull()
  })

  test.each(['approved-pending-contact', 'approved'])(
    'shows the valid-to date once approved (%s) (RA-812 AC06)',
    (stateId) => {
      const summary = buildWithdrawOverseasSiteSummary({
        workItem: aWorkItem({
          stateId,
          payload: { effectiveDate: '2026-12-01' }
        })
      })

      expect(summary.validTo).toEqual({
        key: 'valid-to',
        label: 'Valid to date',
        value: '1 December 2026'
      })
    }
  )

  test.each(['submitted', 'rejected-pending-contact', 'rejected'])(
    'shows no valid-to date when %s, a refusal recording only the submission date (RA-812 AC10)',
    (stateId) => {
      const summary = buildWithdrawOverseasSiteSummary({
        workItem: aWorkItem({
          stateId,
          payload: { effectiveDate: '2026-11-03' }
        })
      })

      expect(summary.validTo).toBeNull()
    }
  )

  test('copes with a work item with no payload', () => {
    const summary = buildWithdrawOverseasSiteSummary({ workItem: {} })

    expect(summary.intro).toContain('withdraw ORS')
    expect(summary.interimSites).toEqual([])
  })
})

describe('interim site headings', () => {
  const interim = (siteId, siteName, addressLine1) => ({
    siteId,
    siteName,
    addressLine1,
    country: 'Denmark'
  })

  test('shows the short address only when two interim sites share a name', () => {
    const summary = buildWithdrawOverseasSiteSummary({
      workItem: {
        id: 'w-1',
        stateId: 'submitted',
        payload: {
          accreditationYear: 2026,
          site: {
            orsId: '007',
            siteName: 'Denmark PR',
            interimSites: [
              interim(1, 'Bharat Recycling', 'Havnegade 1'),
              interim(2, 'Bharat Recycling', 'Kirkegade 2'),
              interim(3, 'Other Recycling', 'Algade 3')
            ]
          }
        }
      }
    })

    expect(summary.interimSites.map((s) => s.shortAddress)).toEqual([
      'Havnegade 1, Denmark',
      'Kirkegade 2, Denmark',
      ''
    ])
  })
})
