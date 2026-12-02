import { orDash } from '#/server/routes/work-items/ors-summary-rows.js'
import { toDisplayLines } from '#/server/routes/work-items/application-summary.js'

/**
 * RA-659 / RA-797 AC2. The New registered ORS's Application summary: the
 * details the operator asked to register, as the "Requested details" of
 * Figma's Case Management service summary frame. A new site has no current
 * version, so there is nothing to compare ("Previous details" is not
 * shown).
 *
 * The operator backend sends the new ORS's details flat on `payload.site`
 * (RA-659 task 005): name, address parts, country, coordinates, contact and
 * recycling operations. The location keeps every address part on its own
 * line, including the state or region and postcode the new-ORS journey
 * collects.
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

/** The labels the other ORS summaries use (`ors-summary-rows.js`). */
const REQUESTED_DETAILS = [
  ['ors-id', 'ORS ID', (site) => toDisplayLines(site.orsId)],
  ['site-name', 'Site name', (site) => toDisplayLines(site.siteName)],
  [
    'location',
    'Location',
    (site) =>
      [
        site.addressLine1,
        site.addressLine2,
        site.townOrCity,
        site.stateOrRegion,
        site.postcode,
        site.country
      ].flatMap(toDisplayLines)
  ],
  ['coordinates', 'Coordinates', (site) => toDisplayLines(site.coordinates)],
  ['contact-name', 'Contact name', (site) => toDisplayLines(site.contactName)],
  [
    'contact-email',
    'Contact email',
    (site) => toDisplayLines(site.contactEmail)
  ],
  [
    'contact-phone',
    'Contact phone number',
    (site) => toDisplayLines(site.contactPhone)
  ],
  [
    'recycling-operation',
    'Operation code',
    (site) => {
      const codes = toDisplayLines(site.operationCodes)
      return codes.length > 0 ? [codes.join(', ')] : []
    }
  ]
]
