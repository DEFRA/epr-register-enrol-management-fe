import { buildOrsCaseHeader } from '#/server/routes/work-items/ors-case-header.js'

/**
 * RA-813. The ORS withdrawal's case header: the update-ORS layout (the
 * application reference above the "Site name (ORS ID)" title; AC1, Q7) with
 * the charge and payment date "-", as a withdrawal is never charged. The
 * payment date the caseworker records when duly making it (Q3) is not shown
 * here, so the header reads as every other uncharged type's (user,
 * 2026-12-09).
 *
 * @param {object} args the `buildCaseHeader` arguments
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildWithdrawOverseasSiteHeader(args) {
  return buildOrsCaseHeader(args, {
    withReference: true,
    charged: false
  })
}
