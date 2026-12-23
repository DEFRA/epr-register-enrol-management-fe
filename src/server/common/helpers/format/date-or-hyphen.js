import { formatDateGds } from '#/config/nunjucks/filters/format-date.js'
import { unwrapMongoDate } from './mongo-date.js'

// The hyphen every empty value in case management shows (RA-659), the same
// as the application summary's `NO_VALUE`.
const NO_VALUE = '-'

/**
 * A stored date (ISO string or Mongo `{ $date }`) through `format`, or the
 * hyphen when it is absent or cannot be parsed (`format` yields '').
 *
 * @param {unknown} value
 * @param {(iso: string) => string} format
 * @returns {string}
 */
export function formatOrHyphen(value, format) {
  const iso = unwrapMongoDate(value)
  if (!iso) {
    return NO_VALUE
  }
  const formatted = format(iso)
  return formatted === '' ? NO_VALUE : formatted
}

/**
 * A date outside the case header in full ("1 February 2027", RA-948), or the
 * hyphen when it is absent or cannot be parsed: the Valid from / Valid to
 * date of the application summary and the Application approval section.
 */
export function formatFullDate(value) {
  return formatOrHyphen(value, formatDateGds)
}
