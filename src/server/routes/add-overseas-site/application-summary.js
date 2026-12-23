import { formatFullDate } from '#/server/common/helpers/format/date-or-hyphen.js'
import {
  STATE_APPROVED,
  STATE_APPROVED_PENDING_CONTACT
} from '#/server/work-items/core/standard-workflow.js'
import { buildOperatorResponse } from '#/server/routes/work-items/operator-response.js'
import {
  NO_VALUE,
  buildInterimSites,
  filesIn
} from '#/server/routes/work-items/application-summary.js'
import {
  SITE_FIELDS,
  besFileViewModel,
  buildOrsInterimSite,
  orDash,
  withShortAddressOnlyForRepeatedNames
} from '#/server/routes/work-items/ors-summary-rows.js'

/**
 * RA-739. The add-ORS Application summary, from the Figma "Application page -
 * Summary" frame: the site being added (`payload.site`, in re-accreditation's
 * overseas site shape) and its interim sites.
 *
 * Every row always renders, so a missing value shows the dash rather than a
 * gap. EU and OECD are not shown (the design has no rows for them).
 *
 * RA-495. A row is `supplied` when the operator gave its value on this
 * request rather than it coming from the site's registration: the operator
 * backend lists those fields in `site.suppliedFields`, named as in
 * `SITE_FIELDS`, and `besEvidence` when the operator uploaded the BES
 * evidence files on the request (3bb.13). The operator can only fill a field
 * the ORS lacks and add BES evidence, so those markers are the whole change:
 * there is no "Previous details" section, as an update would have.
 *
 * @param {object} args
 * @param {object} args.workItem decorated work item
 * @returns {{ validFrom: object | null, operatorResponse: object | null, rows: object[], interimSites: object[] }}
 */
export function buildAddOverseasSiteSummary({ workItem }) {
  const site = workItem?.payload?.site ?? {}
  const workItemId = workItem?.id ?? ''
  const supplied = new Set(
    Array.isArray(site.suppliedFields) ? site.suppliedFields : []
  )

  return {
    validFrom: validFromEntry(workItem),
    // RA-698: the operator's latest response to a query, or null.
    operatorResponse: buildOperatorResponse({ workItem }),
    rows: siteRows(site, workItemId, supplied),
    interimSites: withShortAddressOnlyForRepeatedNames(interimSites(site))
  }
}

// Provisional copy, as the ORS update's summary words it.
const INTERIM_TAGS = {
  change: { text: 'Changed', classes: 'govuk-tag--blue' },
  remove: { text: 'Removed', classes: 'govuk-tag--red' },
  add: { text: 'New interim site', classes: 'govuk-tag--purple' }
}

/**
 * RA-667. The ORS's active interim sites, each as the add would leave it: a
 * changed one with its requested details, a removed one tagged, then the
 * ones the add brings, which have no site number until the grant gives them
 * one. An unchanged site has no tag.
 */
function interimSites(site) {
  const changes = Array.isArray(site.interimSiteChanges)
    ? site.interimSiteChanges.filter((change) => change != null)
    : []
  const changeFor = (interim) =>
    changes.find(
      (change) =>
        change.action !== 'add' &&
        change.interimSiteId != null &&
        String(change.interimSiteId) === String(interim.siteId)
    )
  const existing = buildInterimSites(site, (interim) => {
    const change = changeFor(interim)
    const details =
      change?.action === 'change' && change.proposed
        ? { ...change.proposed, siteNumber: interim.siteNumber }
        : interim
    return tagged(buildOrsInterimSite(details), change?.action)
  })
  const added = changes
    // An addition the operator removed in a query response is no longer one.
    .filter(
      (change) => change.action === 'add' && !change.removedInQueryResponse
    )
    .map((change) =>
      tagged(
        buildOrsInterimSite({
          ...change.proposed,
          siteNumber: grantedSiteNumber(change)
        }),
        'add'
      )
    )
  return [...existing, ...added]
}

/**
 * The number the operator journey's grant gave an interim site an add
 * created: management-be stores it on the `add` change
 * (`interimSiteNumber`) when contact is confirmed. Null, so "-", until then.
 *
 * @param {{ interimSiteNumber?: string | null }} change
 * @returns {string | null}
 */
export function grantedSiteNumber(change) {
  return change?.interimSiteNumber || null
}

function tagged(interimSite, action) {
  const tag = INTERIM_TAGS[action]
  return tag ? { ...interimSite, tag } : interimSite
}

// "Approved" (awaiting the applicant contact) and "Granted".
const APPROVED_STATE_IDS = new Set([
  STATE_APPROVED_PENDING_CONTACT,
  STATE_APPROVED
])

/**
 * The Valid from date: the
 * date the determination recorded (`payload.effectiveDate`, RA-495 AC6), shown
 * above the site's rows. Only an approved or granted case has one to show: a
 * refusal records the submission date there (so management-be can close the
 * case), and nothing takes effect. Absent until there is a date.
 *
 * @returns {{ key: string, label: string, value: string } | null}
 */
export function validFromEntry(workItem) {
  if (!APPROVED_STATE_IDS.has(workItem?.stateId)) {
    return null
  }
  const value = formatFullDate(workItem?.payload?.effectiveDate)
  return value === NO_VALUE
    ? null
    : { key: 'valid-from', label: 'Valid from date', value }
}

function siteRows(site, workItemId, supplied) {
  return [
    ...SITE_FIELDS.map(([key, label, read, suppliedField]) => {
      const lines = read(site)
      return {
        key,
        label,
        kind: 'lines',
        values: orDash(lines),
        supplied: lines.length > 0 && supplied.has(suppliedField)
      }
    }),
    besEvidenceRow(site, workItemId, supplied.has(BES_EVIDENCE_FIELD))
  ]
}

/** 3bb.13: the operator backend's name for BES evidence uploaded on the request. */
const BES_EVIDENCE_FIELD = 'besEvidence'

function besEvidenceRow(site, workItemId, isSupplied) {
  const files = filesIn(site.besEvidence).map((file) =>
    besFileViewModel(file, workItemId)
  )
  return {
    key: 'bes-evidence',
    label: 'Evidence of broadly equivalent standards',
    kind: 'files',
    files,
    supplied: files.length > 0 && isSupplied
  }
}
