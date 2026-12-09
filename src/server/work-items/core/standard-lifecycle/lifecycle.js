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
 *     // update, a new registered ORS). The raw payment values the Duly make
 *     // page shows; the shared page formats them and says "Not provided" for
 *     // a missing one. RA-813: return null for a type that is never charged
 *     // but still takes a payment date (an ORS withdrawal): both show "-".
 *     readPaymentDetails: (workItem) => ({ chargePence, paymentReference }),
 *     // Optional. The management-be calls. Each defaults to the type-less
 *     // Standard-lifecycle endpoint (`/work-items/{id}/duly-make` etc.).
 *     backend: { dulyMake, recordDecision, confirmContact, changeValidFrom },
 *     // Optional. When true the Duly make page lists every work item from
 *     // the same submission, this one included ("Related change
 *     // applications"), read from management-be's
 *     // `GET /work-items/{id}/duly-make`, a submission of one included.
 *     relatedWorkItems: true,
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
 *     // Optional. RA-812 AC04: when true a successful approval goes straight
 *     // to the Confirm applicant contact page rather than the detail page.
 *     // That page shows the approval's pending-contact banner once.
 *     // A refusal still lands on the detail page. Default false.
 *     confirmContactAfterApproval: true,
 *     // Optional. RA-812 AC09: when true choosing Refused clears a date
 *     // typed while Approved was selected (decision-form.js in the browser),
 *     // and a refusal re-rendered with errors shows the date boxes empty.
 *     // Default false.
 *     clearDateOnRefusal: true,
 *     // Optional. RA-812 (the RA-795 design): the persistent pending-contact
 *     // banner's copy by outcome, `{ title, text }` each; an outcome left
 *     // out keeps the default ("Application approved" / "Application
 *     // refused").
 *     pendingContactBanners: { approved, rejected },
 *     // Optional. RA-812 (the RA-795 design): when true the pending-contact
 *     // and Updated banners show "Request ID: {application reference}", and
 *     // a granted case shows the Application Approval section. Default false.
 *     requestPresentation: true
 *   }
 *
 * RA-659. Whether the Duly make page asks for a payment date is not a type
 * setting: it follows the work item's charge, as management-be's
 * `takesPaymentDate` (on `GET /work-items/{id}/duly-make`) says, for every
 * type. A work item with no charge gets no payment date field, shows the
 * charge and payment reference as "-", and sends management-be no date
 * (management-be refuses one).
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
 * RA-812 (the RA-795 design): the pending-contact banners for an in-year
 * change request, which is a request rather than an application.
 */
export const REQUEST_PENDING_CONTACT_BANNERS = Object.freeze({
  approved: Object.freeze({
    title: 'Request approved',
    text: 'The request was approved. You now need to contact the applicant about the decision.'
  }),
  rejected: Object.freeze({
    title: 'Request refused',
    text: 'The request was refused. You now need to contact the applicant about the decision.'
  })
})

/** RA-812 (the RA-795 design): the approved contact-confirmed copy for an in-year change. */
export const CHANGE_GRANTED_CONTACT_CONFIRMED_TEXT =
  'The applicant has been contacted and the change granted.'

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
 * RA-812 AC04: does an approval go straight to Confirm applicant contact?
 *
 * @param {string | null | undefined} typeId
 * @returns {boolean}
 */
export function confirmsContactAfterApproval(typeId) {
  return getStandardLifecycle(typeId)?.confirmContactAfterApproval === true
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
 * RA-812: does the type follow the RA-795 design's request presentation
 * (Request ID on the banners, the Application Approval section)?
 *
 * @param {string | null | undefined} typeId
 * @returns {boolean}
 */
export function usesRequestPresentation(typeId) {
  return getStandardLifecycle(typeId)?.requestPresentation === true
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
 * RA-659: the fallback for whether the Duly make page takes a payment date,
 * used only when management-be's `takesPaymentDate` is not to hand (its
 * read failed). A type that has payment details to read
 * (`standardLifecycle.readPaymentDetails`) can be charged, so it keeps the
 * date and management-be's own check decides; a type with none (an ORS
 * update) is never charged, so it takes none. A type that has not opted in
 * keeps the date (and management-be's own check decides).
 *
 * @param {string | null | undefined} typeId
 * @returns {boolean}
 */
export function takesPaymentDate(typeId) {
  const lifecycle = getStandardLifecycle(typeId)
  return (
    lifecycle === null || typeof lifecycle.readPaymentDetails === 'function'
  )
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
