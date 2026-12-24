import { stateTagClass } from '#/server/work-items/core/state-badge.js'
import { formatFullDate } from '#/server/common/helpers/format/date-or-hyphen.js'
import { DETERMINATION_MADE_ACTION } from '#/server/work-items/core/audit-log-valid-from.js'
import { STATE_APPROVED } from '#/server/work-items/core/standard-workflow.js'
import { evaluateChangeValidFromEligibility } from '#/server/work-items/core/standard-lifecycle/change-valid-from/eligibility.js'
import { canOfferLogDecision } from '#/server/work-items/core/standard-lifecycle/decision/eligibility.js'
import { evaluateDulyMakeEligibility } from '#/server/work-items/core/standard-lifecycle/duly-making/eligibility.js'
import {
  CHANGE_VALID_FROM_PAGE,
  effectiveDateLabel,
  lowerCaseLabel,
  CONFIRM_CONTACT_PAGE,
  confirmContactBanner,
  DECISION_PAGE,
  DULY_MAKE_PAGE,
  getStandardLifecycle,
  lifecyclePageHref,
  showsApprovalSummary,
  takesEffectiveDate,
  usesStandardLifecycle
} from '#/server/work-items/core/standard-lifecycle/lifecycle.js'
import {
  PENDING_CONTACT_STATE_IDS,
  STATE_APPROVED_PENDING_CONTACT,
  STATE_REJECTED_PENDING_CONTACT
} from '#/server/work-items/core/standard-lifecycle/states.js'
import { TERMINAL_STATE_IDS } from './assignment-view-model.js'

// RA-495. ----------------------------------------------------------------
// Standard-lifecycle UI decoration, shared by every type on the Standard
// lifecycle (it was re-accreditation's, RA-132 onwards):
//
//  - `canDulyMake` + `dulyMakeHref` (RA-316) and `canLogDecision` +
//    `logDecisionHref` (RA-410) — whether the "Duly make" / "Make
//    Determination" CTAs render, and where they go. Each is answered by the
//    same eligibility helper that guards the page's own route, against the
//    RAW backend DTO (`source`), so the button and the URL cannot disagree.
//  - `isPendingContact`, `pendingContactBanner` and `confirmContactHref`
//    (RA-527) — step 1 of the determination is done but the applicant has
//    not been contacted: a persistent banner says so, and "Confirm applicant
//    contact" is the only forward action. No due-date change is offered.
//  - RA-932 section 4: every type names the application reference on the
//    pending-contact banner (`applicationReference`); RA-936 / RA-937: then
//    its submission reference (`submissionReference`), left out when the
//    work item has none.
//  - RA-812 / RA-932 section 4: a type with `approvalSummary` (every in-year
//    change) also gets, once granted, the Application approval section
//    (`approvalSummary`).
//  - `isReadOnlyState` + `stateTagClasses` — once the work item is closed
//    the template shows the Outcome panel, coloured from the shared state
//    badge map, instead of any action.
//  - `actionHint` (RA-948 AC2, `buildActionHint`) — the line that leads the
//    actions box, set by the detail controller once the type's own view
//    model has added `canContinueReview`.
// -----------------------------------------------------------------------

// RA-527. The persistent banner on a determination awaiting applicant
// contact, keyed by pending state. RA-948: `text` is the opening clause of
// `confirmContactBanner`'s sentence.
const PENDING_CONTACT_BANNERS = Object.freeze({
  [STATE_APPROVED_PENDING_CONTACT]: Object.freeze({
    title: 'Application approved',
    text: 'Contact the applicant to tell them that their application has been approved'
  }),
  [STATE_REJECTED_PENDING_CONTACT]: Object.freeze({
    title: 'Application refused',
    text: 'Contact the applicant to tell them that their application has been refused'
  })
})

const OUTCOME_BY_PENDING_STATE = Object.freeze({
  [STATE_APPROVED_PENDING_CONTACT]: 'approved',
  [STATE_REJECTED_PENDING_CONTACT]: 'rejected'
})

/**
 * The pending-contact banner copy for a pending state: the type's own
 * (`standardLifecycle.pendingContactBanners`, RA-812) or the default.
 */
function pendingContactCopyFor(typeId, stateId) {
  const outcome = OUTCOME_BY_PENDING_STATE[stateId]
  if (!outcome) {
    return null
  }
  return (
    getStandardLifecycle(typeId)?.pendingContactBanners?.[outcome] ??
    PENDING_CONTACT_BANNERS[stateId]
  )
}

/**
 * RA-812 / RA-932 section 4: the Application approval section of a granted
 * case: its status, who approved it (the latest approving determination in
 * the history, newest first, or "Not recorded") and, for a work item that
 * takes an effective date, the date the determination recorded (`date`
 * null otherwise, and the row left out).
 * Null unless the type shows it and the case is granted.
 */
function buildApprovalSummary(workItem, source) {
  const typeId = workItem.typeId
  if (!showsApprovalSummary(typeId) || workItem.stateId !== STATE_APPROVED) {
    return null
  }
  const takesDate = takesEffectiveDate(typeId, source)
  const approval = (source?.auditLog ?? workItem.auditLog ?? []).find(
    (entry) =>
      entry?.action === DETERMINATION_MADE_ACTION &&
      entry.details?.outcome === 'approved'
  )
  return {
    status: 'Granted',
    approvedBy: approval?.createdByName ?? null,
    dateLabel: takesDate ? effectiveDateLabel(typeId) : null,
    date: takesDate ? formatFullDate(source?.payload?.effectiveDate) : null
  }
}

/**
 * The Standard-lifecycle view-model fields for a work item of `typeId`,
 * without asking whether the type has opted in (re-accreditation's view
 * model always applies them).
 *
 * @param {object} args
 * @param {object} args.workItem the decorated view model
 * @param {object} [args.source] the RAW backend DTO the gates read
 * @param {string|null} [args.accreditationId] shown in the approval's
 *   pending-contact banner (re-accreditation mints one at step 1)
 * @returns {object} the fields to merge into the view model
 */
export function buildStandardLifecycleFields({
  workItem,
  source = workItem,
  accreditationId = null
}) {
  const typeId = workItem.typeId
  const scope = { typeId }
  const isPendingContact = PENDING_CONTACT_STATE_IDS.has(workItem.stateId)
  const pendingContactCopy = pendingContactCopyFor(typeId, workItem.stateId)
  const applicationReference = source?.payload?.applicationReference ?? null
  // RA-936 / RA-937. A work item stored before RA-739 has none.
  const submissionReference = source?.payload?.submissionReference ?? null
  const confirmContactHref = lifecyclePageHref(
    typeId,
    workItem.id,
    CONFIRM_CONTACT_PAGE
  )

  return {
    isPendingContact,
    // Only an approval has an accreditation ID to show.
    pendingContactBanner: pendingContactCopy
      ? {
          title: pendingContactCopy.title,
          ...confirmContactBanner(pendingContactCopy.text, typeId, workItem.id),
          accreditationId,
          ...(applicationReference ? { applicationReference } : {}),
          ...(submissionReference ? { submissionReference } : {})
        }
      : null,
    approvalSummary: buildApprovalSummary(workItem, source),
    confirmContactHref,
    // Belt and braces: management-be projects no `sla-extend` here, but a
    // determination already made must never show a deadline control.
    canChangeDueDate: isPendingContact ? false : workItem.canChangeDueDate,
    canLogDecision: canOfferLogDecision(source, scope),
    logDecisionHref: lifecyclePageHref(typeId, workItem.id, DECISION_PAGE),
    // RA-800. The "Change valid from date" link, through the same gate that
    // guards the page's own route.
    canChangeValidFrom: evaluateChangeValidFromEligibility(source, scope)
      .allowed,
    changeValidFromLabel: `Change ${lowerCaseLabel(effectiveDateLabel(typeId))}`,
    changeValidFromHref: lifecyclePageHref(
      typeId,
      workItem.id,
      CHANGE_VALID_FROM_PAGE
    ),
    canDulyMake: evaluateDulyMakeEligibility(source, scope).allowed,
    dulyMakeHref: lifecyclePageHref(typeId, workItem.id, DULY_MAKE_PAGE),
    isReadOnlyState: TERMINAL_STATE_IDS.has(workItem.stateId),
    // RA-324 (AC08). The terminal "Outcome" tag colour comes from the shared
    // state-badge map so it matches the list and the case header.
    stateTagClasses: stateTagClass(workItem.stateId)
  }
}

// RA-948 AC2. The plain line that leads the actions box, above its buttons.
const ACTION_HINT_PENDING_CONTACT = 'Further action needed'
const ACTION_HINT_DULY_MAKE = 'Duly make or query'
const ACTION_HINT_DETERMINATION = 'Make determination or query'

/**
 * RA-948 AC2. The line that leads the Standard-lifecycle actions box, worked
 * out once from the same flags that pick its buttons, so the template only
 * renders it. "Continue review" is offered only once a duly made case's
 * query is answered (see `re-accreditation-cta.js`), so it takes the duly
 * made line. Null when the box offers no lifecycle step, and on a closed
 * case, whose Outcome panel has no line.
 *
 * Read off the finished view model: `canContinueReview` comes from the
 * type's own view model, layered on after the Standard-lifecycle fields.
 *
 * @param {object} workItem the view model
 * @returns {string|null}
 */
export function buildActionHint({
  isReadOnlyState,
  isPendingContact,
  canDulyMake,
  canLogDecision,
  canContinueReview
}) {
  if (isReadOnlyState) {
    return null
  }
  if (isPendingContact) {
    return ACTION_HINT_PENDING_CONTACT
  }
  if (canDulyMake) {
    return ACTION_HINT_DULY_MAKE
  }
  if (canLogDecision || canContinueReview) {
    return ACTION_HINT_DETERMINATION
  }
  return null
}

/**
 * Layer the Standard-lifecycle fields onto a work item whose type has opted
 * into the Standard lifecycle. Any other work item is returned unchanged.
 *
 * @param {object} args
 * @param {object} args.workItem the decorated view model
 * @param {object} [args.source] the RAW backend DTO the gates read
 * @returns {object}
 */
export function applyStandardLifecycleViewModel({
  workItem,
  source = workItem
}) {
  if (!usesStandardLifecycle(workItem)) {
    return workItem
  }
  return { ...workItem, ...buildStandardLifecycleFields({ workItem, source }) }
}
