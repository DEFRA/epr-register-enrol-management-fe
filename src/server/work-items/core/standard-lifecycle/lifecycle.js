/**
 * RA-495. The shared Standard-workflow lifecycle: the Duly make, Make
 * determination, Confirm applicant contact and (RA-800) Change valid from
 * date pages, their eligibility checks, the detail-page CTAs and the
 * pending-contact banner. Any case type
 * on the Standard workflow can opt in by declaring `standardLifecycle` on its
 * type and mounting `buildStandardLifecycleRoutes(type.id)` from its module's
 * `register(server)`:
 *
 *   standardLifecycle: {
 *     // Optional; left out by a type that is never charged (an ORS
 *     // update, a new registered ORS, an ORS withdrawal). The raw payment values
 *     // the Duly make page shows; the shared page formats them and says "Not
 *     // provided" for a missing one.
 *     readPaymentDetails: (workItem) => ({ chargePence, paymentReference }),
 *     // Optional. The management-be calls. Each defaults to the type-less
 *     // Standard-lifecycle endpoint (`/work-items/{id}/duly-make` etc.).
 *     backend: { dulyMake, recordDecision, confirmContact, changeValidFrom },
 *     // Optional. The "Applicant contacted" success banner's copy by
 *     // outcome, `{ title, text }` each; an outcome left out keeps the
 *     // default (accreditation granted / refused). RA-667: or a function of
 *     // the work item, for a type whose copy differs by item.
 *     contactConfirmedBanners: { approved, rejected },
 *     // Optional. RA-495 AC6: when true the Make determination page asks
 *     // for a valid from date, required on approval and hidden on refusal
 *     // (see `decision/effective-date.js`), and (RA-800) it can be
 *     // corrected while the approval awaits applicant contact. RA-667: or a
 *     // function of the work item, for a type that takes it for some only.
 *     effectiveDate: true,
 *     // Optional. RA-813: what that date is called, default "Valid from
 *     // date". RA-812: an ORS withdrawal's is the date the ORS is valid to,
 *     // so it says "Valid to date" on the Make determination page, its
 *     // errors, the change link, the Updated banner and the history rows.
 *     effectiveDateLabel: 'Valid to date',
 *     // Optional. RA-812 AC09: when true choosing Refused clears a date
 *     // typed while Approved was selected (decision-form.js in the browser),
 *     // and a refusal re-rendered with errors shows the date boxes empty.
 *     // Default false.
 *     clearDateOnRefusal: true,
 *     // Optional. RA-812 (the RA-795 design): the persistent pending-contact
 *     // banner's copy by outcome, `{ title, text }` each; an outcome left
 *     // out keeps the default ("Application approved" / "Application
 *     // refused"). RA-948: `text` is the opening clause, which the banner
 *     // continues with " and then confirm that you've contacted them."
 *     // (`confirmContactBanner`), so it has no full stop of its own.
 *     pendingContactBanners: { approved, rejected },
 *     // Optional. RA-812 / RA-932 section 4: when true a granted case shows the
 *     // Application approval section at the top of its Application summary
 *     // (Status, Approved by and, for a type that takes an effective date,
 *     // that date). Default false. Every in-year change opts in;
 *     // re-accreditation keeps its "Accreditation issued" panel instead.
 *     approvalSummary: true
 *   }
 *
 * RA-659. Whether the Duly make page asks for a payment date is not a type
 * setting: it follows the work item's charge, as management-be's
 * `takesPaymentDate` (on `GET /work-items/{id}/duly-make`) says, for every
 * type. A work item with no charge gets no payment date field, shows the
 * charge and payment reference as "-", and sends management-be no date
 * (management-be refuses one). RA-893: only a charge above 0 on the work
 * item itself takes one; when management-be can't say, the page shows an
 * error rather than guess.
 *
 * The pages live under `/work-items/{typeId}/{id}/…`, so re-accreditation's
 * keep their existing URLs. Their copy, status labels and badges are the
 * same for every type (the Standard workflow's).
 */

import { getWorkItemType } from '../registry.js'

export const DULY_MAKE_PAGE = 'duly-make'
export const DECISION_PAGE = 'decision'
export const CONFIRM_CONTACT_PAGE = 'confirm-contact'
// RA-800. Correct the valid from date while a determination awaits contact.
export const CHANGE_VALID_FROM_PAGE = 'change-valid-from'

// The title of every type's one-time "Applicant contacted" success banner
// (`contactConfirmedBanners`): the default copy's and each type's own.
export const CONTACT_CONFIRMED_TITLE = 'Applicant contacted'

/**
 * The URL of one of a type's lifecycle pages for a work item.
 *
 * @param {string} typeId
 * @param {string} id work item id
 * @param {string} page one of the `*_PAGE` constants
 * @returns {string}
 */
export function lifecyclePageHref(typeId, id, page) {
  return `/work-items/${encodeURIComponent(typeId)}/${encodeURIComponent(id)}/${page}`
}

/**
 * RA-948. The sentence of the pending-contact and Updated banners: `lead`,
 * then " and then confirm that you've contacted them." with those last words
 * a link to the Confirm applicant contact page. The banner renders
 * `{text} <a href="{linkHref}">{linkText}</a>.`
 *
 * @param {string} lead the opening clause, e.g. "Contact the applicant to
 *   tell them that their application has been approved"
 * @param {string} typeId
 * @param {string} id work item id
 * @returns {{ text: string, linkText: string, linkHref: string }}
 */
export function confirmContactBanner(lead, typeId, id) {
  return {
    text: `${lead} and then`,
    linkText: "confirm that you've contacted them",
    linkHref: lifecyclePageHref(typeId, id, CONFIRM_CONTACT_PAGE)
  }
}

/**
 * The route path of one of a type's lifecycle pages.
 *
 * @param {string} typeId
 * @param {string} page one of the `*_PAGE` constants
 * @returns {string}
 */
export function lifecycleRoutePath(typeId, page) {
  return `/work-items/${typeId}/{id}/${page}`
}

/**
 * The type's Standard-lifecycle declaration, or null when the type is not
 * registered or has not opted in.
 *
 * @param {string | null | undefined} typeId
 * @returns {object | null}
 */
export function getStandardLifecycle(typeId) {
  return getWorkItemType(typeId)?.standardLifecycle ?? null
}

/**
 * RA-495 AC6: does the type's Make determination page take an effective date?
 * RA-667: `standardLifecycle.effectiveDate` may be a function of the work item,
 * for a type that takes one for some of its work items only (a new ORS takes
 * one when it is a New approved ORS).
 *
 * @param {string | null | undefined} typeId
 * @param {object} [workItem]
 * @returns {boolean}
 */
export function takesEffectiveDate(typeId, workItem) {
  const effectiveDate = getStandardLifecycle(typeId)?.effectiveDate
  return typeof effectiveDate === 'function'
    ? effectiveDate(workItem) === true
    : effectiveDate === true
}

export const DEFAULT_EFFECTIVE_DATE_LABEL = 'Valid from date'

/**
 * RA-813: what the type calls its effective date (the title-case label, e.g.
 * "Valid from date"). Every type says "Valid from date" unless it declares
 * `standardLifecycle.effectiveDateLabel`.
 *
 * @param {string | null | undefined} typeId
 * @returns {string}
 */
export function effectiveDateLabel(typeId) {
  return (
    getStandardLifecycle(typeId)?.effectiveDateLabel ??
    DEFAULT_EFFECTIVE_DATE_LABEL
  )
}

/**
 * RA-812 AC09: does a refusal clear the date typed on the Make determination
 * page?
 *
 * @param {string | null | undefined} typeId
 * @returns {boolean}
 */
export function clearsDateOnRefusal(typeId) {
  return getStandardLifecycle(typeId)?.clearDateOnRefusal === true
}

/**
 * RA-812 / RA-932 section 4: does a granted case of the type show the
 * Application approval section?
 *
 * @param {string | null | undefined} typeId
 * @returns {boolean}
 */
export function showsApprovalSummary(typeId) {
  return getStandardLifecycle(typeId)?.approvalSummary === true
}

/**
 * The label in running text: "valid from date", "valid to date".
 *
 * @param {string} label
 * @returns {string}
 */
export function lowerCaseLabel(label) {
  return label.charAt(0).toLowerCase() + label.slice(1)
}

/**
 * Has this work item's type opted into the Standard lifecycle?
 *
 * @param {{ typeId?: string } | null | undefined} workItem
 * @returns {boolean}
 */
export function usesStandardLifecycle(workItem) {
  return getStandardLifecycle(workItem?.typeId) !== null
}

/**
 * The type a lifecycle page or CTA is scoped to, for an eligibility check.
 *
 * Every lifecycle route lives under its type's prefix, and nothing
 * guarantees the work item behind an arbitrary `{id}` IS of that type, so a
 * work item of another type is refused (`wrong-type`). An unregistered type
 * is a wiring fault, not a user error: refused distinctly
 * (`type-not-registered`) and logged, so whoever hits it looks at the server
 * wiring rather than at the work item.
 *
 * @param {object} workItem the RAW backend DTO
 * @param {string} typeId the type the route or CTA belongs to
 * @param {{ error: Function }} logger
 * @param {string} purpose what was refused, for the log
 * @returns {{ type: object } | { reason: string }}
 */
export function resolveScopedType(workItem, typeId, logger, purpose) {
  if (workItem?.typeId != null && workItem.typeId !== typeId) {
    return { reason: 'wrong-type' }
  }
  const type = getWorkItemType(typeId)
  if (!type) {
    logger.error(
      { typeId },
      `Work item type is not registered; refusing ${purpose}`
    )
    return { reason: 'type-not-registered' }
  }
  return { type }
}

async function backendApi() {
  return import('#/server/common/helpers/backend-api/backend-api.js')
}

/**
 * A `standardLifecycle.backend` for the management-be lifecycle endpoints
 * under `/work-items/{typeSegment}/{id}/…`, or the type-less ones when no
 * segment is given. The client is loaded lazily so tests can stub it without
 * mocking `undici`.
 *
 * @param {string | null} [typeSegment]
 * @returns {{ dulyMake: Function, recordDecision: Function, confirmContact: Function, changeValidFrom: Function }}
 */
export function buildLifecycleBackend(typeSegment = null) {
  const withSegment = (args) => (typeSegment ? { ...args, typeSegment } : args)
  return Object.freeze({
    dulyMake: async (args) =>
      (await backendApi()).dulyMakeWorkItem(withSegment(args)),
    recordDecision: async (args) =>
      (await backendApi()).recordWorkItemDecision(withSegment(args)),
    confirmContact: async (args) =>
      (await backendApi()).confirmWorkItemApplicantContact(withSegment(args)),
    changeValidFrom: async (args) =>
      (await backendApi()).changeValidFromWorkItem(withSegment(args))
  })
}

const DEFAULT_BACKEND = buildLifecycleBackend()

/**
 * The management-be call a type uses for one lifecycle step: its own when it
 * declares one, otherwise the type-less endpoint.
 *
 * @param {string} typeId
 * @param {'dulyMake' | 'recordDecision' | 'confirmContact' | 'changeValidFrom'} step
 * @returns {Function}
 */
export function lifecycleBackendCall(typeId, step) {
  return getStandardLifecycle(typeId)?.backend?.[step] ?? DEFAULT_BACKEND[step]
}
