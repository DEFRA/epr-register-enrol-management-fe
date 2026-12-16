import {
  assignedToEntry,
  chargeEntry,
  dueOnEntry,
  materialEntry,
  paymentDateEntry,
  requestTypeEntry,
  resolveOrganisationId,
  statusEntry
} from '#/server/routes/work-items/case-header.js'
import { NO_VALUE } from '#/server/routes/work-items/application-summary.js'

/**
 * RA-838 AC10. The tonnage band upgrade's case header. There is no site, so
 * the title is the organisation and its number (Figma 1:4973), as
 * re-accreditation's. No reference caption: the breadcrumb shows the
 * reference, as for every in-year change. The meta items are the ORS
 * header's (`ors-case-header.js`), in the same places (RA-497: the
 * accreditation number first in the second row, then the material, as every
 * other type's header has them), with the charge read from the top of the
 * payload (`payload.chargePence`, the band fee difference plus the admin fee)
 * rather than a site's. No Submitted date, though the design has one: every
 * case header keeps to two rows (docs/work-items.md).
 *
 * @param {object} args the `buildCaseHeader` arguments
 * @param {object} args.header the header fields every type shares
 * @param {object} args.workItem decorated work item
 * @param {object|null} args.assignment assignment view model, when available
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildUpgradeTonnageBandHeader({
  header,
  workItem,
  assignment
}) {
  const payload = workItem?.payload ?? {}
  return {
    ...header,
    organisationName: payload.organisationName || NO_VALUE,
    organisationId: resolveOrganisationId(payload),
    meta: [
      requestTypeEntry(workItem),
      statusEntry(workItem),
      assignedToEntry(workItem, assignment),
      dueOnEntry(workItem),
      {
        key: 'accreditation-number',
        label: 'Accreditation number',
        value: payload.accreditationReference || NO_VALUE
      },
      materialEntry(payload),
      chargeEntry(payload.chargePence),
      paymentDateEntry(payload)
    ]
  }
}
