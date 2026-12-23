import {
  formatDateGds,
  formatDateShortGds
} from '#/config/nunjucks/filters/format-date.js'
import { formatChargeAmount } from '#/server/common/helpers/format/charge-amount.js'
import { unwrapMongoDate } from '#/server/common/helpers/format/mongo-date.js'
import { materialLabel } from '#/server/work-items/core/materials.js'
import { getWorkItemType } from '#/server/work-items/core/registry.js'
import { stateTagClass } from '#/server/work-items/core/state-badge.js'
import { requestTypeLabel } from '#/server/work-items/core/request-type-label.js'
// Single definition of the "no value" glyph, shared with the application
// summary rather than redeclared here.
import { NO_VALUE } from './application-summary.js'

/**
 * Case header view model (RA-295 AC01).
 *
 * Every individual work item page (the summary tab and the history tab)
 * renders the same full-bleed case header, so the model is built once here
 * and shared. The header carries the eight pieces of information AC01 lists:
 *
 *   1. a back link to the Applications list,
 *   2. the accreditation ref / application ID,
 *   3. the organisation name, and
 *   4. the organisation ID,
 *   5. material,          6. status,
 *   7. assigned to,       8. due on, and 9. registration number,
 *
 * plus (RA-493) 10. payment date and 11. the charge, and (RA-495, to match
 * add-ORS) application type.
 *
 * (1)-(4) are the breadcrumb + title lines; the rest are the meta grid.
 * (RA-936) The submission reference is the caption between them.
 *
 * RA-739. A type with a header of its own supplies
 * `buildCaseHeader({ header, workItem, assignment })`, given the fields every
 * header shares: add-ORS's is in `routes/add-overseas-site/case-header.js`.
 *
 * The model is intentionally pre-formatted strings only: the macro that
 * renders it stays pure presentation and cannot reach into the payload.
 */

const BACK_HREF = '/work-items'
const BACK_TEXT = 'Applications'
const UNASSIGNED = 'Unassigned'
export const NOT_RECEIVED = 'Not received'

/**
 * The header's payment date (RA-493). management-be stamps
 * `payload.paymentDate` (a `yyyy-MM-dd` DateOnly) when the work item is
 * marked Duly made, or earlier when the operator backend records a GOV.UK Pay
 * card payment on it (RA-720). Until it is present (or if it cannot be
 * parsed) it reads "Not received" (AC04). Duly making records
 * no amount paid, so the header shows the charge itself (see `chargeEntry`)
 * and this date alone says whether it has been paid (user, 2026-11-19).
 *
 * @returns {string}
 */
export function formatPaymentDate(payload) {
  const iso = unwrapMongoDate(payload?.paymentDate)
  const date = iso ? formatDateShortGds(iso) : ''
  return date === '' ? NOT_RECEIVED : date
}

/**
 * The amount owed, from submission. `0` is a legitimate charge and formats
 * as "£0.00"; an absent or malformed one is the hyphen.
 */
export function chargeEntry(pence) {
  return {
    key: 'charge',
    label: 'Charge',
    value: formatChargeAmount(pence) ?? NO_VALUE
  }
}

export function paymentDateEntry(payload) {
  return {
    key: 'payment-date',
    label: 'Payment date',
    value: formatPaymentDate(payload)
  }
}

/**
 * A date for the case header ("1 Feb 2027"), or the hyphen when it is
 * absent or cannot be parsed: the SLA due date, which management-be leaves
 * null until the SLA clock starts (RA-295).
 */
export function formatHeaderDate(value) {
  return formatOrHyphen(value, formatDateShortGds)
}

/**
 * A date outside the case header in full ("1 February 2027", RA-948), or the
 * hyphen when it is absent or cannot be parsed: the Valid from / Valid to
 * date of the application summary and the Application approval section.
 */
export function formatFullDate(value) {
  return formatOrHyphen(value, formatDateGds)
}

function formatOrHyphen(value, format) {
  const iso = unwrapMongoDate(value)
  if (!iso) {
    return NO_VALUE
  }
  const formatted = format(iso)
  return formatted === '' ? NO_VALUE : formatted
}

// RA-503: operatorOrganisationId means two different things depending on how the work item was
// created. Real operator submissions (epr-register-enrol-backend's HttpCaseWorkingApiAdapter)
// send ReEx's internal Mongo ObjectId — never safe to show an operator or regulator. The
// case-management admin "create work item" form (re-accreditation/create/schema.js) instead
// validates it as a genuine 6-digit organisation number before submission (RA-448), so for THOSE
// items it's already the correct value. A 24-char hex ObjectId can never match this pattern, so
// shape alone tells the two apart.
const SIX_DIGIT_ORG_NUMBER = /^\d{6}$/

/**
 * Resolve the operator/regulator-safe organisation id to display in the case header.
 *
 * Prefers `operatorOrgNumber` (the numeric value HttpCaseWorkingApiAdapter now sends for real
 * operator submissions). Falls back to `operatorOrganisationId` only when it is itself
 * genuinely 6-digit numeric — i.e. an admin-created work item, not ReEx's ObjectId — so this
 * never reintroduces the ObjectId leak RA-503 fixes.
 */
export function resolveOrganisationId(payload) {
  if (
    payload.operatorOrgNumber !== undefined &&
    payload.operatorOrgNumber !== null
  ) {
    return payload.operatorOrgNumber
  }
  const organisationId = payload.operatorOrganisationId
  return typeof organisationId === 'string' &&
    SIX_DIGIT_ORG_NUMBER.test(organisationId)
    ? organisationId
    : null
}

/**
 * @param {object} args
 * @param {object} args.workItem decorated work item (see detail.controller.js)
 * @param {object} [args.assignment] assignment view model, when available
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildCaseHeader({ workItem, assignment = null }) {
  const payload = workItem?.payload ?? {}
  const header = {
    backHref: BACK_HREF,
    backText: BACK_TEXT,
    // RA-249. The header's reference line is navigational, so it may fall
    // back to the work item id when the human RA-* reference is absent.
    applicationRef: payload.applicationReference ?? workItem?.id ?? NO_VALUE,
    // RA-936. The submission reference (the one the operator quotes) is
    // captioned under the breadcrumb, for every type, labelled as on the
    // action pages: `Submission reference SUB-…`. A work item stored before
    // RA-739 has none, so it has no caption.
    ...(payload.submissionReference
      ? { caption: `Submission reference ${payload.submissionReference}` }
      : {})
  }

  const type = getWorkItemType(workItem?.typeId)
  if (type?.buildCaseHeader) {
    return type.buildCaseHeader({ header, workItem, assignment })
  }

  return {
    ...header,
    organisationName: payload.organisationName || NO_VALUE,
    organisationId: resolveOrganisationId(payload),
    meta: reAccreditationMeta({ workItem, assignment, payload })
  }
}

/**
 * The work item type's display name, under a label that fits a
 * re-accreditation as well as a change request (user, 2026-11-19). The key
 * keeps RA-739's testid.
 */
export function requestTypeEntry(workItem) {
  return {
    key: 'request-type',
    label: 'Application type',
    value: workItem?.typeDisplayName || NO_VALUE
  }
}

export function materialEntry(payload) {
  return {
    key: 'material',
    label: 'Material',
    value: payload.material
      ? materialLabel(payload.material, payload.glassRecyclingProcess)
      : NO_VALUE
  }
}

export function statusEntry(workItem) {
  return {
    key: 'status',
    label: 'Application status',
    value: workItem?.stateDisplayName || workItem?.stateId || NO_VALUE,
    // RA-324 (AC08). Status keeps the shared state-badge colour so the
    // case header and the Applications list colour a given status
    // identically. `stateTagClass` is set by `decorateForCaseHeader` (or
    // the detail controller's decorator); when it is absent (a caller that
    // has not decorated the work item) the value simply renders as text.
    tagClass: workItem?.stateTagClass ?? null
  }
}

export function assignedToEntry(workItem, assignment) {
  return {
    key: 'assigned-to',
    label: 'Assigned to',
    value:
      assignment?.assignedToName ??
      workItem?.assignedToName ??
      workItem?.assignedToId ??
      UNASSIGNED
  }
}

export function dueOnEntry(workItem) {
  return {
    key: 'due-on',
    label: 'Due date',
    // RA-359 part 2. A `Cancelled` SLA (terminal/withdrawn item) is a
    // stopped clock: management-be keeps `slaDueDate`, but showing it here
    // would imply a live deadline the caseworker must still meet. Suppress
    // it to the hyphen, matching a work item whose clock never started.
    // OnTrack/AtRisk/Breached keep the date.
    value:
      workItem?.slaState === 'Cancelled'
        ? NO_VALUE
        : formatHeaderDate(workItem?.slaDueDate)
  }
}

/**
 * The same fields in the same places as add-ORS's, two rows of four: the
 * case, then what it is for and its payment. Sequence alone controls
 * placement. The charge is the amount owed, shown from submission.
 *
 * No Submitted by or Submitted on (user, 2026-12-09), so the header keeps to
 * two rows. Like add-ORS, no Valid from date: the decision panel shows the
 * accreditation start date once Granted.
 */
function reAccreditationMeta({ workItem, assignment, payload }) {
  return [
    requestTypeEntry(workItem),
    statusEntry(workItem),
    assignedToEntry(workItem, assignment),
    dueOnEntry(workItem),
    {
      key: 'registration-number',
      label: 'Registration number',
      value: payload.registrationNumber || NO_VALUE
    },
    materialEntry(payload),
    chargeEntry(payload.chargeAmountPence),
    paymentDateEntry(payload)
  ]
}

/**
 * A state's display name from its work item type's declaration, or the raw
 * state id when the type does not declare it.
 *
 * @param {object|null} type the registered work item type
 * @param {string} stateId
 * @returns {string}
 */
export function stateDisplayName(type, stateId) {
  return (
    type?.states?.find((state) => state.id === stateId)?.displayName ?? stateId
  )
}

/**
 * Decorate a raw work item with the fields the case header and tabs read:
 * its request type label (RA-681: from its type and its own payload), and
 * its state's display name and badge colour. Every work item page builds its header from a work item
 * decorated this way, so a case type gets its own header on every tab
 * (RA-739). The detail page's own decorator sets the same fields.
 *
 * @param {object} workItem raw work item from management-be
 * @returns {object}
 */
export function decorateForCaseHeader(workItem) {
  const type = getWorkItemType(workItem.typeId)
  return {
    ...workItem,
    // RA-681. The request type label for this work item's own payload.
    typeDisplayName:
      requestTypeLabel(type, workItem.payload) ?? workItem.typeId,
    stateDisplayName: stateDisplayName(type, workItem.stateId),
    stateTagClass: stateTagClass(workItem.stateId)
  }
}

// Single source of truth for the tab's key (SonarCloud S1192 — the string
// was repeated three times across the tab definition, the active check, and
// the filter below).
export const RECYCLING_OPERATIONS_TAB_KEY = 'recycling-operations'
export const APPLICATION_SUMMARY_TAB_KEY = 'application-summary'
export const APPLICATION_HISTORY_TAB_KEY = 'application-history'
export const ADDITIONAL_INFORMATION_TAB_KEY = 'additional-information'
// RA-495. Add-ORS tabs: Accreditation summary (RA-769) and Related change
// requests (RA-770).
export const ACCREDITATION_SUMMARY_TAB_KEY = 'accreditation-summary'
export const RELATED_REQUESTS_TAB_KEY = 'related-requests'

// RA-469 follow-up. Product asked for the "Recycling operations" tab to be
// hidden for now — the copy may be reworded before it's shown again. This
// only suppresses its entry in the tab bar below (via the filter in
// buildCaseTabs); the route, controller, and page it points to are
// untouched and still work for anyone who has the URL. Remove the key (or
// empty the set) once product confirms the tab is ready to show again.
//
// Deliberately a set of hidden keys, not a boolean "hide" flag on a shared
// function — SonarCloud's S2301 flags the latter ("provide multiple
// methods instead of using a flag to determine which action to take"), and
// a data-driven filter has no dead branch to leave uncovered in the first
// place: the same tabs.filter() call below exercises both the "excluded"
// and "included" outcomes across the four tabs in every existing test.
const HIDDEN_TAB_KEYS = new Set([RECYCLING_OPERATIONS_TAB_KEY])

// The tabs a type's case has unless it declares its own `caseTabs` (RA-739,
// RA-495: add-ORS has Application summary, Accreditation summary, Related
// change requests and Application history).
const DEFAULT_CASE_TAB_KEYS = [
  APPLICATION_SUMMARY_TAB_KEY,
  RECYCLING_OPERATIONS_TAB_KEY,
  APPLICATION_HISTORY_TAB_KEY,
  ADDITIONAL_INFORMATION_TAB_KEY
]

/**
 * RA-770, RA-681. "Related change applications (n)" (user decision 2026-11-30; it
 * was "Related change requests (n)" in the design), where n is how
 * many requests came in the submission (the work item's
 * `payload.submissionSize`). A work item stored before RA-739 has no size and
 * no submission reference, so it was submitted on its own: (1), as the tab
 * itself lists it.
 */
function relatedChangeApplicationsTabText(relatedCount) {
  return `Related change applications (${Number.isInteger(relatedCount) ? relatedCount : 1})`
}

/**
 * RA-739. Does a work item type's case have this tab? A page for a tab the
 * type's case doesn't have is not found for that type's work items. A hidden
 * tab (HIDDEN_TAB_KEYS) is still part of the case: only its tab bar entry is
 * hidden.
 *
 * @param {object|null} type the registered work item type
 * @param {string} tabKey
 */
export function caseHasTab(type, tabKey) {
  return (type?.caseTabs ?? DEFAULT_CASE_TAB_KEYS).includes(tabKey)
}

/**
 * The tab strip of an individual work item page: the four tabs a case has
 * by default (RA-295, RA-434, RA-469), narrowed to the type's own
 * `caseTabs` when it declares them (RA-739). "Application summary" is the detail page itself; "Recycling
 * operations" (RA-469) lists each overseas reprocessing site's recycling
 * operation codes — currently hidden, see HIDDEN_TAB_KEYS above;
 * "Application history" is the audit log page; "Additional
 * information" (RA-434) is the six-field summary list re-ex/Case Management
 * service data that has nowhere else to live.
 *
 * RA-469 deliberately positions "Recycling operations" SECOND — immediately
 * after "Application summary" — even though the ticket's own text was
 * written when only two tabs existed and described it as sitting "between
 * Application summary and Application history". "Application history" and
 * "Additional information" both keep their existing order relative to each
 * other; only the new tab is inserted.
 *
 * RA-495. "Accreditation summary" and "Related change requests" sit between
 * "Application summary" and "Application history" (Figma "Flows 5"); only
 * types that declare them in `caseTabs` (add-ORS) have them.
 *
 * @param {object} args
 * @param {string} args.workItemId
 * @param {'summary'|'recycling-operations'|'history'|'additional-information'|'accreditation-summary'|'related-requests'} args.active
 * @param {string|null} [args.typeId] the work item's type
 * @param {number|null} [args.relatedCount] RA-770: how many requests came in
 *   the work item's submission (its `payload.submissionSize`), shown in the
 *   Related change requests tab's label (1 when absent); only the add-ORS tab
 *   pages pass it
 */
export function buildCaseTabs({
  workItemId,
  active,
  typeId = null,
  relatedCount = null
}) {
  const base = `/work-items/${encodeURIComponent(workItemId)}`
  const tabs = [
    {
      key: APPLICATION_SUMMARY_TAB_KEY,
      text: 'Application summary',
      href: base,
      active: active === 'summary'
    },
    {
      key: ACCREDITATION_SUMMARY_TAB_KEY,
      text: 'Accreditation summary',
      href: `${base}/${ACCREDITATION_SUMMARY_TAB_KEY}`,
      active: active === ACCREDITATION_SUMMARY_TAB_KEY
    },
    {
      key: RELATED_REQUESTS_TAB_KEY,
      text: relatedChangeApplicationsTabText(relatedCount),
      href: `${base}/${RELATED_REQUESTS_TAB_KEY}`,
      active: active === RELATED_REQUESTS_TAB_KEY
    },
    {
      key: RECYCLING_OPERATIONS_TAB_KEY,
      text: 'Recycling operations',
      href: `${base}/recycling-operations`,
      active: active === RECYCLING_OPERATIONS_TAB_KEY
    },
    {
      key: APPLICATION_HISTORY_TAB_KEY,
      text: 'Application history',
      href: `${base}/audit-log`,
      active: active === 'history'
    },
    {
      key: ADDITIONAL_INFORMATION_TAB_KEY,
      text: 'Additional information',
      href: `${base}/additional-information`,
      active: active === 'additional-information'
    }
  ]
  const type = getWorkItemType(typeId)
  return tabs.filter(
    (tab) => caseHasTab(type, tab.key) && !HIDDEN_TAB_KEYS.has(tab.key)
  )
}
