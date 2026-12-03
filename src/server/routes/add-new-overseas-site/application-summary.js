import {
  orDash,
  SITE_FIELDS
} from '#/server/routes/work-items/ors-summary-rows.js'
import { interimSiteAddressLines } from '#/server/routes/work-items/application-summary.js'

/**
 * RA-659 / RA-797 AC2. The New registered ORS's Application summary: the
 * details the operator asked to register, as the "Requested details" of
 * Figma's Case Management service summary frame. A new site has no current
 * version, so there is nothing to compare ("Previous details" is not
 * shown).
 *
 * The operator backend sends the new ORS's details flat on `payload.site`
 * (RA-659 task 005): name, address parts, country, coordinates, contact and
 * recycling operations.
 *
 * @param {object} args
 * @param {object} args.workItem decorated work item
 * @returns {{ rows: { key: string, label: string, values: string[] }[] }}
 */
export function buildAddNewOverseasSiteSummary({ workItem }) {
  const site = workItem?.payload?.site ?? {}
  return {
    rows: REQUESTED_DETAILS.map(([key, label, read]) => ({
      key,
      label,
      values: orDash(read(site))
    }))
  }
}

const sharedField = (key) => SITE_FIELDS.find(([fieldKey]) => fieldKey === key)

// Unlike an existing ORS, the new-ORS journey collects a state or region and a
// postcode, the interim site's address shape. Figma (739 1129:29536, RA-797's
// design) shows the location on one line, so every part is joined.
const oneLine = (site) => {
  const lines = interimSiteAddressLines(site)
  return lines.length > 0 ? [lines.join(', ')] : []
}

const REQUESTED_DETAILS = [
  sharedField('ors-id'),
  sharedField('site-name'),
  ['location', 'Location', oneLine],
  sharedField('coordinates'),
  sharedField('contact-name'),
  sharedField('contact-email'),
  sharedField('contact-phone'),
  sharedField('recycling-operation')
]
