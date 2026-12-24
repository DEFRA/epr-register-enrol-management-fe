import { describe, expect, test } from 'vitest'

import { formatFullDate, formatOrHyphen } from './date-or-hyphen.js'

describe('#formatOrHyphen', () => {
  test('formats an ISO string or the Mongo extended-JSON shape', () => {
    const format = (iso) => `formatted ${iso}`
    expect(formatOrHyphen('2027-02-01', format)).toBe('formatted 2027-02-01')
    expect(formatOrHyphen({ $date: '2027-02-01' }, format)).toBe(
      'formatted 2027-02-01'
    )
  })

  test('renders a hyphen when the value is absent or the format yields nothing', () => {
    expect(formatOrHyphen(null, () => 'x')).toBe('-')
    expect(formatOrHyphen('not-a-date', () => '')).toBe('-')
  })
})

describe('#formatFullDate (RA-948)', () => {
  test('writes the date in full, with no leading zero, in UK local time', () => {
    expect(formatFullDate('2027-02-01T00:00:00Z')).toBe('1 February 2027')
    expect(formatFullDate({ $date: '2026-06-26T23:30:00Z' })).toBe(
      '27 June 2026'
    )
  })

  test('renders a hyphen when absent or unparseable', () => {
    expect(formatFullDate(undefined)).toBe('-')
    expect(formatFullDate('not-a-date')).toBe('-')
  })
})
