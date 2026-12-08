/**
 * RA-495 AC6: the effective date on the Make determination page, for a type
 * whose `standardLifecycle.effectiveDate` is true (add-ORS, withdrawal and,
 * since RA-854, re-accreditation).
 *
 * An approval must name it: the date the operator's accreditation shows the
 * site, or for re-accreditation the accreditation itself, as accredited from. RA-795: it must fall between 1 January and
 * 31 December (inclusive) of the work item's accreditation year, so it may be
 * before the submission date or in the future. A refusal is not asked for one
 * (the field is hidden when Refused is selected, and nothing is sent);
 * management-be records the submission date for it.
 *
 * ⚠ THE FOUR ERROR CODES ARE A SHARED CONTRACT WITH management-be, which
 * answers a rejected date with a 400 carrying `errorCode` (one of these) and
 * `field: "effectiveDate"`. The same codes drive the local checks here, so
 * the caseworker sees one sentence per rule whichever side rejects. The local
 * checks matter more than usual: the decision note is posted before the
 * decision, so a date the backend rejected would leave the note behind.
 *
 * The year-bound rule lives in `validateEffectiveDate`, so the Change valid
 * from date page can apply the same one.
 *
 * The range copy is not in Figma (which has no error states); content design
 * has approved it.
 */

import { readDateInput } from '../date-input.js'
import { DEFAULT_EFFECTIVE_DATE_LABEL, lowerCaseLabel } from '../lifecycle.js'

export const EFFECTIVE_DATE_FIELD = 'effectiveDate'

/** The GOV.UK date-input component id, and the error-summary anchor. */
export const EFFECTIVE_DATE_ID = 'effective-date'
export const EFFECTIVE_DATE_ANCHOR = `#${EFFECTIVE_DATE_ID}-day`

export const ERROR_REQUIRED = 'effective-date-required'
export const ERROR_INVALID = 'effective-date-invalid'
export const ERROR_BEFORE_YEAR_START = 'effective-date-before-year-start'
export const ERROR_AFTER_YEAR_END = 'effective-date-after-year-end'

const MIN_FOUR_DIGIT_YEAR = 1000
const MAX_FOUR_DIGIT_YEAR = 9999

/** The accreditation year's last day, 31 December (`Date.UTC` months are 0-11). */
const DECEMBER_INDEX = 11
const LAST_DAY_OF_DECEMBER = 31

const EFFECTIVE_DATE_ERROR_CODES = new Set([
  ERROR_REQUIRED,
  ERROR_INVALID,
  ERROR_BEFORE_YEAR_START,
  ERROR_AFTER_YEAR_END
])

/**
 * RA-854: a `YYYY-MM-DD` string as the three date-input values (unpadded, as
 * a caseworker would type them), or `null` when it is not one.
 *
 * @param {unknown} iso
 * @returns {{ day: string, month: string, year: string } | null}
 */
export function splitIsoDate(iso) {
  const match =
    typeof iso === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null
  if (!match) {
    return null
  }
  const [, year, month, day] = match
  return { day: String(Number(day)), month: String(Number(month)), year }
}

/**
 * Is this an effective-date rejection from management-be (bind it to the
 * field), or something else (a banner)?
 */
export function isEffectiveDateErrorCode(code) {
  return typeof code === 'string' && EFFECTIVE_DATE_ERROR_CODES.has(code)
}

/**
 * The sentence for an effective-date error code, or null for an unknown code
 * (or a year-named range code with no year to name).
 *
 * @param {string} code
 * @param {number | null | undefined} accreditationYear
 * @param {string} [label] RA-813: the type's name for the date
 */
export function effectiveDateMessage(
  code,
  accreditationYear,
  label = DEFAULT_EFFECTIVE_DATE_LABEL
) {
  // RA-813: `label` is the type's name for the date ("Valid from date"
  // unless it declares another).
  switch (code) {
    case ERROR_REQUIRED:
      return `Enter the ${lowerCaseLabel(label)}`
    case ERROR_INVALID:
      return `${label} must be a real date`
    case ERROR_BEFORE_YEAR_START:
      return accreditationYear == null
        ? null
        : `${label} must be on or after 1 January ${accreditationYear}`
    case ERROR_AFTER_YEAR_END:
      return accreditationYear == null
        ? null
        : `${label} must be on or before 31 December ${accreditationYear}`
    default:
      return null
  }
}

/**
 * The accreditation year a work item was submitted with, or null when it is
 * missing or not a 4-digit whole number (management-be then answers a date
 * with a server error).
 *
 * @param {{ payload?: { accreditationYear?: unknown } } | null | undefined} workItem
 * @returns {number | null}
 */
export function accreditationYearOf(workItem) {
  const year = workItem?.payload?.accreditationYear
  return isFourDigitYear(year) ? year : null
}

function isFourDigitYear(year) {
  return (
    Number.isInteger(year) &&
    year >= MIN_FOUR_DIGIT_YEAR &&
    year <= MAX_FOUR_DIGIT_YEAR
  )
}

/**
 * Validate the three boxes against the work item's accreditation year:
 * required, a real date, then 1 January to 31 December of that year inclusive.
 *
 * @param {{ day?: string, month?: string, year?: string }} values
 * @param {number | null | undefined} accreditationYear see
 *   `accreditationYearOf`. When it is unreadable the bounds are left to
 *   management-be, which always has it.
 * @returns {{ ok: true, value: string } | { ok: false, errorCode: string }}
 */
export function validateEffectiveDate(values, accreditationYear) {
  const read = readDateInput(values)
  if (!read.ok) {
    return {
      ok: false,
      errorCode: read.error === 'required' ? ERROR_REQUIRED : ERROR_INVALID
    }
  }

  if (isFourDigitYear(accreditationYear)) {
    if (read.utcTime < Date.UTC(accreditationYear, 0, 1)) {
      return { ok: false, errorCode: ERROR_BEFORE_YEAR_START }
    }
    const yearEnd = Date.UTC(
      accreditationYear,
      DECEMBER_INDEX,
      LAST_DAY_OF_DECEMBER
    )
    if (read.utcTime > yearEnd) {
      return { ok: false, errorCode: ERROR_AFTER_YEAR_END }
    }
  }

  return { ok: true, value: read.value }
}
