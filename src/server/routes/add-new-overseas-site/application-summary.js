import {
  buildOrsInterimSite,
  orDash,
  SITE_FIELDS,
  withShortAddressOnlyForRepeatedNames
} from '#/server/routes/work-items/ors-summary-rows.js'
import {
  buildInterimSites,
  interimSiteAddressLines
} from '#/server/routes/work-items/application-summary.js'

/**
 * RA-659 / RA-797 AC2. The New registered ORS's Application summary: the
 * details the operator asked to register, as the "Requested details" of
 * Figma's Case Management service summary frame. A new site has no current
 * version, so there is nothing to compare ("Previous details" is not
 * shown).
 *
 * The operator backend sends the new ORS's details flat on `payload.site`
 * (RA-659 task 005): name, address parts, country, coordinates, contact and
 * recycling operations. User, 2026-12-03: also every other detail
 * re-accreditation's add-ORS takes (Basel/OECD codes, rejected or returned
 * loads, conditions of export for Steel and Aluminium) and its interim sites,
 * which have no site number until the grant.
 *
 * @param {object} args
 * @param {object} args.workItem decorated work item
 * @returns {{ rows: { key: string, label: string, values: string[] }[], interimSites: object[] }}
 */
export function buildAddNewOverseasSiteSummary({ workItem }) {
  const site = workItem?.payload?.site ?? {}
  return {
    rows: REQUESTED_DETAILS.filter(
      ([key]) =>
        key !== 'conditions-of-export' || site.conditionsOfExport != null
    ).map(([key, label, read]) => ({
      key,
      label,
      values: orDash(read(site))
    })),
    interimSites: withShortAddressOnlyForRepeatedNames(
      buildInterimSites(site, buildOrsInterimSite)
    )
  }
}

const sharedField = (key) => SITE_FIELDS.find(([fieldKey]) => fieldKey === key)

// Unlike an existing ORS, the new-ORS journey collects a state or region and a
// postcode, the interim site's address shape, each kept on its own line.
const REQUESTED_DETAILS = [
  sharedField('ors-id'),
  sharedField('site-name'),
  ['location', 'Location', interimSiteAddressLines],
  sharedField('coordinates'),
  sharedField('contact-name'),
  sharedField('contact-email'),
  sharedField('contact-phone'),
  sharedField('recycling-operation'),
  sharedField('basel-codes'),
  sharedField('repatriated-loads'),
  // Asked of Steel and Aluminium ORSs only, so shown only when answered.
  sharedField('conditions-of-export')
]
