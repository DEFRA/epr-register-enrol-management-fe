import { describe, expect, test } from 'vitest'

import { buildUpgradeTonnageBandSummary } from './application-summary.js'

function summaryFor(tonnageBand) {
  return buildUpgradeTonnageBandSummary({
    workItem: { id: 'w-1', payload: { tonnageBand } }
  })
}

describe('RA-838: tonnage band upgrade Application summary', () => {
  test.each([
    ['UpTo500', 'UpTo5000', 'Up to 500 tonnes', 'Up to 5,000 tonnes'],
    ['UpTo5000', 'UpTo10000', 'Up to 5,000 tonnes', 'Up to 10,000 tonnes'],
    ['UpTo10000', 'Over10000', 'Up to 10,000 tonnes', 'More than 10,000 tonnes']
  ])(
    'compares %s with %s as a changed Tonnage band row',
    (fromBand, toBand, previous, requested) => {
      expect(summaryFor({ fromBand, toBand }).rows).toEqual([
        {
          key: 'tonnage-band',
          label: 'Tonnage band',
          previous,
          requested,
          changed: true
        }
      ])
    }
  )

  test('shows the dash for a band the payload does not have', () => {
    expect(summaryFor(undefined).rows[0]).toMatchObject({
      previous: '-',
      requested: '-',
      changed: false
    })
    expect(summaryFor({ toBand: 'UpTo5000' }).rows[0]).toMatchObject({
      previous: '-',
      requested: 'Up to 5,000 tonnes',
      changed: true
    })
  })

  test('shows a band it does not know as sent', () => {
    expect(
      summaryFor({ fromBand: 'UpTo500', toBand: 'UpTo20000' }).rows[0].requested
    ).toBe('UpTo20000')
  })

  test('copes with no work item', () => {
    expect(
      buildUpgradeTonnageBandSummary({ workItem: undefined }).rows[0]
    ).toMatchObject({ previous: '-', requested: '-' })
  })
})
