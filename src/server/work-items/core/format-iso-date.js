import { format } from 'date-fns/format'
import { isValid } from 'date-fns/isValid'
import { parse } from 'date-fns/parse'

import { GDS_DATE_FORMAT } from '#/config/nunjucks/filters/format-date.js'

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * A plain `YYYY-MM-DD` date for display in full, with no leading zero
 * ("7 March 2026", RA-948); anything else yields `null`. A calendar date, so
 * no time zone conversion applies. A date that does not exist
 * ("2026-02-30") is still written, as `dd/mm/yyyy` as before RA-948.
 */
export function formatIsoDate(value) {
  const raw = String(value ?? '')
  const match = ISO_DATE.exec(raw)
  if (!match) {
    return null
  }
  const date = parse(raw, 'yyyy-MM-dd', new Date())
  if (!isValid(date)) {
    const [, year, month, day] = match
    return `${day}/${month}/${year}`
  }
  return format(date, GDS_DATE_FORMAT)
}
