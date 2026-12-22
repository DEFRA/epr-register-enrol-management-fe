import { buildOrsCaseHeader } from '#/server/routes/work-items/ors-case-header.js'

/**
 * RA-813. The ORS withdrawal's case header: the update-ORS layout (the
 * "Site name (ORS ID)" title; AC1, Q7, under the shared submission reference
 * caption, RA-936) with the charge "-", as a withdrawal is never charged.
 * As for an update, no payment date is taken when duly making it (AC4), so
 * the payment date is "-" too.
 *
 * @param {object} args the `buildCaseHeader` arguments
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildWithdrawOverseasSiteHeader(args) {
  return buildOrsCaseHeader(args, {
    charged: false
  })
}
