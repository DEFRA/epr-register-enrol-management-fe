import { formatDateTimeGds } from '#/config/nunjucks/filters/format-date.js'
import {
  NO_VALUE,
  fileViewModel,
  toDisplayLines
} from '#/server/routes/work-items/application-summary.js'

/**
 * RA-698. The operator's response to an add-ORS or (RA-856) update-ORS query,
 * as management-be records it on the work item's payload
 * (`payload.latestQueryResponse`) when the operator resubmits
 * (`resume-from-query`):
 *  - `siteChanges`: ORS field -> `{ from, to }`. RA-935: an approved ORS
 *    update's response may add `baselCodes`, `operationCodes` and
 *    `conditionsOfExport` to an ORS that held none; management-be records
 *    the codes comma-joined ("B1010,B1020") and conditions of export as
 *    "true" / "false";
 *  - `interimSiteChanges[]`: `{ siteId, siteNumber, changes }`, changes as above
 *    (RA-667: an interim site the request adds has no id or number yet, and is
 *    `{ changeId, changes }`, its add's id in `site.interimSiteChanges`);
 *  - AC02B: `addedInterimSites[]` (`changeId`, `details`) and
 *    `removedInterimSites[]` (`siteId`, `siteNumber`, `changeId`): the interim
 *    sites the response adds and removes, for a type that has them;
 *  - `besEvidenceFiles[]`: the new files (`fileId`, `filename`, `s3Key`, ...);
 *  - `responderContactDetails` (`fullName`, `role`) and `submittedAt`.
 * Only the latest response is kept there; earlier ones are on the audit log
 * as `query-responded` entries.
 */

const SITE_FIELD_LABELS = {
  siteName: 'ORS name',
  addressLine1: 'Address line 1',
  addressLine2: 'Address line 2',
  townOrCity: 'Town or city',
  stateOrRegion: 'State or region',
  postcode: 'Postcode',
  country: 'Country',
  operationCodes: 'Recycling operations',
  // RA-935: an approved ORS update's response may add these when the ORS held none.
  baselCodes: 'Basel/OECD codes',
  conditionsOfExport: 'Conditions of export',
  contactName: 'Contact name',
  contactEmail: 'Contact email',
  contactPhone: 'Contact phone number',
  rejectedLoadsArrangements: 'Arrangements for rejected or returned loads'
}

/** The latest response recorded on the work item, or null. */
export function findOperatorResponse(workItem) {
  const latest = workItem?.payload?.latestQueryResponse
  return latest != null && typeof latest === 'object' ? latest : null
}

/**
 * Raw BES files the operator uploaded in their latest response. The backend
 * only accepts files its upload scan has cleared, so they are shown as clean.
 */
export function operatorResponseBesFiles(workItem) {
  const files = findOperatorResponse(workItem)?.besEvidenceFiles
  return Array.isArray(files)
    ? files.map((file) => ({ scanStatus: 'Clean', ...file }))
    : []
}

const text = (value) => {
  const lines = toDisplayLines(value)
  return lines.length > 0 ? lines.join(', ') : NO_VALUE
}

/**
 * RA-935: management-be records codes comma-joined ("R3,R4") and conditions of
 * export as "true" / "false", so they read as the summary rows show them.
 */
const codes = (value) =>
  text(typeof value === 'string' ? value.split(',') : value)

const BOOLEAN_STRINGS = new Map([
  ['true', true],
  ['false', false]
])

const yesNo = (value) => text(BOOLEAN_STRINGS.get(value) ?? value)

const SITE_FIELD_FORMATS = {
  baselCodes: codes,
  operationCodes: codes,
  conditionsOfExport: yesNo
}

const isPair = (value) =>
  value != null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  'to' in value

function changeRows(changes) {
  return Object.entries(changes ?? {}).map(([key, value]) => {
    const pair = isPair(value)
    const oldValue = pair ? value.from : undefined
    const newValue = pair ? value.to : value
    const format = SITE_FIELD_FORMATS[key] ?? text
    return {
      key,
      label: SITE_FIELD_LABELS[key] ?? key,
      oldValue: oldValue === undefined ? null : format(oldValue),
      newValue: format(newValue)
    }
  })
}

// The interim site's name as the request leaves it: an added one's, or (RA-667)
// the requested name of an existing one the request changes, else its own.
function interimSiteName(site, response) {
  const changes = Array.isArray(site?.interimSiteChanges)
    ? site.interimSiteChanges
    : []
  if (response.changeId != null) {
    const added = changes.find(
      (change) =>
        change?.action === 'add' &&
        String(change.changeId) === String(response.changeId)
    )
    return added?.proposed?.siteName ?? null
  }
  const interimSites = Array.isArray(site?.interimSites)
    ? site.interimSites
    : []
  const found = interimSites.find(
    (s) =>
      (response.siteId != null && s.siteId === response.siteId) ||
      (response.siteNumber != null && s.siteNumber === response.siteNumber)
  )
  const changed = changes.find(
    (change) =>
      change?.action === 'change' &&
      found?.siteId != null &&
      String(change.interimSiteId) === String(found.siteId)
  )
  return changed?.proposed?.siteName ?? found?.siteName ?? null
}

const array = (value) => (Array.isArray(value) ? value : [])

const lineOf = (details) =>
  [
    details?.siteName,
    details?.country,
    array(details?.operationCodes).join(', ')
  ]
    .filter(Boolean)
    .join(', ')

// AC02B: a removed interim site, named from the ORS's record of it, or from
// the addition it takes back.
function removedInterimSiteName(site, removed) {
  const added = array(site?.interimSiteChanges).find(
    (change) =>
      removed.changeId != null &&
      String(change?.changeId) === String(removed.changeId) &&
      change.proposed
  )
  if (added) {
    return added.proposed.siteName ?? null
  }
  const found = array(site?.interimSites).find(
    (s) =>
      (removed.siteId != null && s.siteId === removed.siteId) ||
      (removed.siteNumber != null && s.siteNumber === removed.siteNumber)
  )
  return found?.siteName ?? null
}

function submitterOf(response) {
  const { fullName, role } = response.responderContactDetails ?? {}
  return [fullName, role].filter(Boolean).join(', ') || NO_VALUE
}

/**
 * @param {object} args
 * @param {object} args.workItem decorated work item (its `payload.latestQueryResponse` is read)
 * @returns {object|null} null when the operator has not responded
 */
export function buildOperatorResponse({ workItem }) {
  const response = findOperatorResponse(workItem)
  if (!response) {
    return null
  }
  const site = workItem?.payload?.site ?? {}
  const workItemId = workItem?.id ?? ''
  const siteChanges = changeRows(response.siteChanges)
  const interimSites = (
    Array.isArray(response.interimSiteChanges)
      ? response.interimSiteChanges
      : []
  ).map((interim) => ({
    siteNumber: interim.siteNumber ?? null,
    isNew: interim.changeId != null,
    siteName: interimSiteName(site, interim),
    changes: changeRows(interim.changes)
  }))
  return {
    submittedBy: submitterOf(response),
    submittedAt:
      formatDateTimeGds(response.submittedAt ?? response.respondedAt) ||
      NO_VALUE,
    changes: siteChanges,
    interimSites: interimSites.filter((i) => i.changes.length > 0),
    addedInterimSites: array(response.addedInterimSites).map((added) => ({
      key: added.changeId ?? lineOf(added.details),
      line: lineOf(added.details)
    })),
    removedInterimSites: array(response.removedInterimSites).map((removed) => ({
      key: removed.changeId ?? removed.siteNumber ?? removed.siteId,
      siteNumber: removed.siteNumber ?? null,
      line: removedInterimSiteName(site, removed) ?? NO_VALUE
    })),
    besFiles: operatorResponseBesFiles(workItem).map((file) =>
      fileViewModel(file, workItemId)
    )
  }
}
