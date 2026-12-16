/**
 * RA-770. The Related change requests tab of an In-Year Change case: every
 * request submitted with this one (management-be matches them on the
 * submission reference), ten to a page, with this one first on page 1, each
 * linking to its own case. Read-only.
 */

import {
  NO_PAYMENT,
  formatChargeAmount
} from '#/server/common/helpers/format/charge-amount.js'
import { getWorkItemType } from '#/server/work-items/core/registry.js'
import { getStandardLifecycle } from '#/server/work-items/core/standard-lifecycle/lifecycle.js'
import { requestTypeLabel } from '#/server/work-items/core/request-type-label.js'
import { stateTagClass } from '#/server/work-items/core/state-badge.js'
import { NO_VALUE } from './application-summary.js'
import { stateDisplayName } from './case-header.js'

export const RELATED_REQUESTS_UNAVAILABLE =
  'Related change applications are not available at the moment.'
export const ACCREDITATION_HEADING = 'Accreditation'

/**
 * One request from the same submission: its reference, site ("Name (ORS id)",
 * or null for a type with no site, RA-497: a tonnage band upgrade),
 * type, charge and status. A type that is never charged (a new registered
 * ORS, an ORS update, an ORS withdrawal) shows no charge, as its case header
 * and Duly make page do, never "£0.00" (RA-813). A charged
 * type's missing charge is the empty value.
 */
export function relatedWorkItemRow(related) {
  const type = getWorkItemType(related.typeId)
  return {
    id: related.id,
    reference: related.applicationReference || NO_VALUE,
    site: siteLabel(related),
    // RA-681. management-be's related item carries no payload, only its site's
    // `selected` flag, which is all a type's per-item label reads.
    type:
      requestTypeLabel(type, { site: { selected: related.selected } }) ??
      related.typeId ??
      NO_VALUE,
    charge: isNeverCharged(related)
      ? NO_PAYMENT
      : (formatChargeAmount(related.chargePence) ?? NO_VALUE),
    status: stateDisplayName(type, related.stateId),
    statusTagClass: stateTagClass(related.stateId)
  }
}

/**
 * RA-813: a request that is never charged: its standard-lifecycle type has no
 * payment details (an ORS update, an ORS withdrawal). RA-667: a new ORS reads
 * them only when it is approved, so the request's own `selected` flag decides.
 */
function isNeverCharged(related) {
  const lifecycle = getStandardLifecycle(related.typeId)
  return (
    lifecycle !== null &&
    (lifecycle.readPaymentDetails === undefined ||
      lifecycle.readPaymentDetails({
        payload: { site: { selected: related.selected } }
      }) === null)
  )
}

/**
 * "Site name (ORS id)", as in the add-ORS case header title. Null when the
 * request has neither (RA-497: a tonnage band upgrade has no site), so the
 * tab shows no site line rather than the dash.
 */
function siteLabel({ siteName, orsId }) {
  if (!siteName && !orsId) {
    return null
  }
  const name = siteName || NO_VALUE
  return orsId ? `${name} (${orsId})` : name
}

/**
 * The table's view model from management-be's page: the heading count, the
 * rows and the pagination, which is null for a single page.
 *
 * @param {object} args
 * @param {object} args.related management-be's `related-work-items` body
 * @param {string} args.basePath the tab's own path, for the page links
 * @param {string} args.currentId the case being viewed, whose row is not a
 *   link, since it would only reopen this case
 */
export function buildRelatedRequests({ related, basePath, currentId }) {
  const { totalCount, page, pageSize } = related
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  return {
    totalCount,
    rows: related.items.map((item) => ({
      ...relatedWorkItemRow(item),
      current: item.id === currentId
    })),
    pagination: buildPagination({ basePath, page, totalPages })
  }
}

/**
 * A govukPagination structure, or null when there is one page (AC2). The
 * page-1 link has no `page=`, so it is the tab's own URL.
 */
function buildPagination({ basePath, page, totalPages }) {
  if (totalPages <= 1) {
    return null
  }
  const href = (target) =>
    target > 1 ? `${basePath}?page=${target}` : basePath
  const items = []
  for (let number = 1; number <= totalPages; number++) {
    items.push({ number, href: href(number), current: number === page })
  }
  return {
    previous: page > 1 ? { href: href(page - 1) } : null,
    next: page < totalPages ? { href: href(page + 1) } : null,
    items
  }
}

/**
 * The page asked for in the query, as management-be reads it: digits only, or
 * page 1. The digits go through as they are, so management-be clamps a page
 * past the end, however long, to the last page.
 */
export function requestedPage(raw) {
  return typeof raw === 'string' && /^\d+$/.test(raw) ? raw : '1'
}
