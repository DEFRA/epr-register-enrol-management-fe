import { buildOperatorResponse } from '#/server/routes/work-items/operator-response.js'
import {
  grantedSiteNumber,
  validFromEntry
} from '#/server/routes/add-overseas-site/application-summary.js'
import {
  besFileViewModel,
  buildOrsInterimSite,
  orDash,
  SITE_FIELDS,
  withShortAddressOnlyForRepeatedNames
} from '#/server/routes/work-items/ors-summary-rows.js'
import {
  filesIn,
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
 * (RA-659): name, address parts, country, coordinates, contact and
 * recycling operations.
 *
 * RA-667. A New approved ORS (`site.selected`) adds the accreditation
 * answers, in re-accreditation's shape as add-ORS's (Basel/OECD codes,
 * rejected or returned loads, conditions of export), and its BES evidence.
 * Task 012: and the interim sites it adds, as cards with no site number ("-")
 * until the grant numbers them (`grantedSiteNumber`). Every one is new, so
 * none is tagged.
 *
 * @param {object} args
 * @param {object} args.workItem decorated work item
 * Task 013: and the operator's latest response to a query, as add-ORS's.
 * And, once Approved or Granted, the Valid from date the determination
 * recorded, as add-ORS's (`validFromEntry`).
 *
 * @returns {{ validFrom: object | null, operatorResponse: object | null, rows: object[], interimSites: object[] }}
 */
export function buildAddNewOverseasSiteSummary({ workItem }) {
  const site = workItem?.payload?.site ?? {}
  const approved = site.selected === true
  const details = approved
    ? [...REQUESTED_DETAILS, ...ACCREDITATION_DETAILS]
    : REQUESTED_DETAILS
  const rows = details.map(([key, label, read]) => ({
    key,
    label,
    kind: 'lines',
    values: orDash(read(site))
  }))
  return {
    // A New registered ORS takes no Valid from date, so shows none.
    validFrom: approved ? validFromEntry(workItem) : null,
    operatorResponse: buildOperatorResponse({ workItem }),
    rows: approved ? [...rows, besEvidenceRow(site, workItem?.id ?? '')] : rows,
    interimSites: approved ? addedInterimSites(site) : []
  }
}

function addedInterimSites(site) {
  const changes = Array.isArray(site.interimSiteChanges)
    ? site.interimSiteChanges
    : []
  return withShortAddressOnlyForRepeatedNames(
    changes
      // An addition the operator removed in a query response is no longer one.
      .filter(
        (change) =>
          change?.action === 'add' &&
          change.proposed &&
          !change.removedInQueryResponse
      )
      .map((change) =>
        buildOrsInterimSite({
          ...change.proposed,
          siteNumber: grantedSiteNumber(change)
        })
      )
  )
}

function besEvidenceRow(site, workItemId) {
  return {
    key: 'bes-evidence',
    label: 'Evidence of broadly equivalent standards',
    kind: 'files',
    files: filesIn(site.besEvidence).map((file) =>
      besFileViewModel(file, workItemId)
    )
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

const ACCREDITATION_DETAILS = [
  sharedField('basel-codes'),
  sharedField('repatriated-loads'),
  sharedField('conditions-of-export')
]
