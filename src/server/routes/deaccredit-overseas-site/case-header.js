import { buildOrsCaseHeader } from '#/server/routes/work-items/ors-case-header.js'
import { paymentDateEntry } from '#/server/routes/work-items/case-header.js'

/**
 * RA-813. The ORS withdrawal's case header: the update-ORS layout (the
 * application reference above the "Site name (ORS ID)" title, and the site's
 * location after the accreditation number; AC1, Q7) with the charge "-", as a
 * withdrawal is never charged. Unlike an update, the caseworker records a
 * payment date when duly making it (Q3), so the payment date shows as the
 * other types' does.
 *
 * @param {object} args the `buildCaseHeader` arguments
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildDeaccreditOverseasSiteHeader(args) {
  const header = buildOrsCaseHeader(args, {
    withReferenceAndLocation: true,
    charged: false
  })
  const payload = args.workItem?.payload ?? {}
  return {
    ...header,
    meta: header.meta.map((entry) =>
      entry.key === 'payment-date' ? paymentDateEntry(payload) : entry
    )
  }
}
