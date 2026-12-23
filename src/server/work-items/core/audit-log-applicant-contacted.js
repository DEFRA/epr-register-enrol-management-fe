/**
 * Audit log rendering for the "Contact applicant" step (RA-840).
 *
 * management-be's `applicant-contacted` entry carries `details.approvalDate`
 * (`YYYY-MM-DD`) when an approval takes its date from the determination
 * rather than from the caseworker (a tonnage band upgrade, an ORS update).
 * An entry without one, such as a refusal's, has nothing extra to show.
 */

import { formatIsoDate } from './format-iso-date.js'

export const APPLICANT_CONTACTED_ACTION = 'applicant-contacted'

/** The "Approval date" row when the entry carries a valid date, else no rows. */
export function applicantContactedRows(details) {
  const approvalDate = formatIsoDate(details?.approvalDate)
  return approvalDate === null
    ? []
    : [{ key: 'Approval date', value: approvalDate }]
}
