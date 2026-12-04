import { formatHeaderDate } from '#/server/routes/work-items/case-header.js'
import { effectiveDateLabel } from '#/server/work-items/core/standard-lifecycle/lifecycle.js'
import {
  STATE_APPROVED,
  STATE_APPROVED_PENDING_CONTACT
} from '#/server/work-items/core/standard-workflow.js'
import {
  EM_DASH,
  buildInterimSites,
  filesIn,
  firstLineOr
} from '#/server/routes/work-items/application-summary.js'
import {
  SITE_FIELDS,
  besFileViewModel,
  buildOrsInterimSite,
  orDash,
  withShortAddressOnlyForRepeatedNames
} from '#/server/routes/work-items/ors-summary-rows.js'

/**
 * RA-813 AC2. The ORS withdrawal's Application summary: the ORS being
 * withdrawn (`payload.site`, add-ORS's site shape), read-only, with its
 * interim sites. Approving the withdrawal removes the ORS and all of its
 * interim sites, which the page says in an inset.
 *
 * The rows and labels are the ones add-ORS's summary uses
 * (`ors-summary-rows.js`), so the two never describe an ORS differently.
 *
 * @param {object} args
 * @param {object} args.workItem decorated work item
 * @returns {{ intro: string, validTo: object | null, rows: object[], interimSites: object[], interimSitesNotice: string | null }}
 */
export function buildWithdrawOverseasSiteSummary({ workItem }) {
  const payload = workItem?.payload ?? {}
  const site = payload.site ?? {}
  const interimSites = withShortAddressOnlyForRepeatedNames(
    buildInterimSites(site, buildOrsInterimSite)
  )

  return {
    intro: introFor(site, payload.accreditationYear),
    validTo: validToEntry(workItem),
    rows: siteRows(site, workItem?.id ?? ''),
    interimSites,
    interimSitesNotice: interimSites.length > 0 ? INTERIM_SITES_NOTICE : null
  }
}

function introFor(site, year) {
  const orsId = firstLineOr(site.orsId, EM_DASH)
  const accreditation = year
    ? `their ${year} accreditation`
    : 'their accreditation'
  // Provisional copy: not in the design, pending content design review.
  return `The operator wants to withdraw ORS ${orsId} from ${accreditation}.`
}

// Provisional copy: not in the design, pending content design review.
const INTERIM_SITES_NOTICE =
  'Approving this withdrawal removes the overseas reprocessing site and all of its interim sites.'

const WITHDRAW_TYPE_ID = 'withdraw-overseas-site'

const APPROVED_STATE_IDS = new Set([
  STATE_APPROVED_PENDING_CONTACT,
  STATE_APPROVED
])

/**
 * RA-812 AC06: the date the ORS is valid to, once the caseworker has approved
 * the withdrawal. A refusal records the submission date there, and nothing is
 * withdrawn, so it is not shown (AC09). Labelled as the type labels it.
 */
function validToEntry(workItem) {
  if (!APPROVED_STATE_IDS.has(workItem?.stateId)) {
    return null
  }
  const value = formatHeaderDate(workItem?.payload?.effectiveDate)
  return value === EM_DASH
    ? null
    : { key: 'valid-to', label: effectiveDateLabel(WITHDRAW_TYPE_ID), value }
}

function siteRows(site, workItemId) {
  const files = filesIn(site.besEvidence).map((file) =>
    besFileViewModel(file, workItemId)
  )
  return [
    ...SITE_FIELDS.map(([key, label, read]) => ({
      key,
      label,
      kind: 'lines',
      values: orDash(read(site))
    })),
    {
      key: 'bes-evidence',
      label: 'Evidence of broadly equivalent standards',
      kind: 'files',
      files
    }
  ]
}
