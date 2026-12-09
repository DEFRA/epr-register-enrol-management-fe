import { buildOrsCaseHeader } from '#/server/routes/work-items/ors-case-header.js'

/**
 * RA-782. The ORS update's case header: the shared ORS case header (site name
 * and ORS id as the title, add-ORS's meta items). No reference caption or
 * location: the breadcrumb shows the reference and the Application summary
 * the location (user, 2026-12-09). An update is never paid for, so its charge
 * and payment date read "-" (AC4), as on its Duly make page.
 *
 * @param {object} args the `buildCaseHeader` arguments
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildUpdateOverseasSiteHeader(args) {
  return buildOrsCaseHeader(args, {
    charged: false,
    // RA-683: a registered ORS's update is of the registration, whether or
    // not the operator is accredited, so its header shows the registration
    // number.
    registrationOnly:
      args.workItem?.payload?.site?.selected === false ? true : undefined
  })
}
