import { format, isValid, parse } from 'date-fns'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * A plain `YYYY-MM-DD` date for display in full, with no leading zero
 * ("7 March 2026", RA-948); anything else, or a date that does not exist,
 * yields `null`. A calendar date, so no time zone conversion applies.
 */
export function formatIsoDate(value) {
  const raw = String(value ?? '')
  if (!ISO_DATE.test(raw)) {
    return null
  }
  const date = parse(raw, 'yyyy-MM-dd', new Date())
  return isValid(date) ? format(date, 'd MMMM yyyy') : null
}
