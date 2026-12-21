/**
 * RA-527. Standard-workflow state ids and groupings that code outside the
 * workflow declaration needs to name. Kept apart from the modules, which pull
 * in their routes and controllers, so a controller or formatter can import
 * them without risking an import cycle. RA-495: shared by every type on the
 * Standard lifecycle (re-accreditation's `states.js` re-exports them).
 */

import {
  STATE_APPROVED,
  STATE_APPROVED_PENDING_CONTACT,
  STATE_ASSESSMENT_IN_PROGRESS,
  STATE_ASSESSMENT_STARTED,
  STATE_AWAITING_DECISION,
  STATE_DULY_MADE,
  STATE_QUERIED,
  STATE_REJECTED,
  STATE_REJECTED_PENDING_CONTACT,
  STATE_UPDATED
} from '../standard-workflow.js'

export { STATE_APPROVED_PENDING_CONTACT, STATE_REJECTED_PENDING_CONTACT }

/**
 * The states in which a determination has been made (step 1) but not yet
 * applied, because the applicant has not been contacted. Not closed: the
 * case stays reassignable so someone else can make the contact, and
 * "Confirm applicant contact" (step 2) is the only way on. One list, read by
 * the detail page and the confirm-contact routes alike.
 */
export const PENDING_CONTACT_STATE_IDS = new Set([
  STATE_APPROVED_PENDING_CONTACT,
  STATE_REJECTED_PENDING_CONTACT
])

/**
 * RA-932 section 4. The states an application is only ever in once it has been
 * duly made: duly made itself and every state after it, up to and including
 * the final Granted or Refused. Not `withdrawn`, which an application can
 * reach without being duly made, and not the query waypoints, which say
 * nothing of their own (see {@link hasBeenDulyMade}).
 */
const DULY_MADE_STATE_IDS = new Set([
  STATE_DULY_MADE,
  STATE_ASSESSMENT_STARTED,
  STATE_ASSESSMENT_IN_PROGRESS,
  STATE_AWAITING_DECISION,
  ...PENDING_CONTACT_STATE_IDS,
  STATE_APPROVED,
  STATE_REJECTED
])

/**
 * Is the work item a `typeId` work item awaiting confirmation of applicant
 * contact?
 *
 * @param {{ typeId?: string, stateId?: string } | null | undefined} workItem
 * @param {{ typeId: string }} scope the type whose page is asking
 * @returns {boolean}
 */
export function isPendingContact(workItem, { typeId }) {
  return (
    workItem?.typeId === typeId &&
    PENDING_CONTACT_STATE_IDS.has(workItem.stateId)
  )
}

/**
 * RA-932 section 4. Has the `typeId` work item already been duly made? A queried
 * or updated item answers by the state it will return to (`originStateId`),
 * which is `duly-made` or later once it has been.
 *
 * @param {{ typeId?: string, stateId?: string, originStateId?: string } | null | undefined} workItem
 * @param {{ typeId: string }} scope the type whose page is asking
 * @returns {boolean}
 */
export function hasBeenDulyMade(workItem, { typeId }) {
  if (workItem?.typeId !== typeId) {
    return false
  }
  const isWaypoint =
    workItem.stateId === STATE_QUERIED || workItem.stateId === STATE_UPDATED
  return DULY_MADE_STATE_IDS.has(
    isWaypoint ? workItem.originStateId : workItem.stateId
  )
}

/**
 * RA-932 section 4. Is the `typeId` work item granted: approved and the applicant
 * contacted?
 *
 * @param {{ typeId?: string, stateId?: string } | null | undefined} workItem
 * @param {{ typeId: string }} scope the type whose page is asking
 * @returns {boolean}
 */
export function isGranted(workItem, { typeId }) {
  return workItem?.typeId === typeId && workItem.stateId === STATE_APPROVED
}

/**
 * RA-932 section 4. Has the `typeId` work item's determination been applied:
 * granted or refused, the applicant contacted? Not `withdrawn`, which is
 * final without a determination.
 *
 * @param {{ typeId?: string, stateId?: string } | null | undefined} workItem
 * @param {{ typeId: string }} scope the type whose page is asking
 * @returns {boolean}
 */
export function isContacted(workItem, { typeId }) {
  return (
    workItem?.typeId === typeId &&
    (workItem.stateId === STATE_APPROVED || workItem.stateId === STATE_REJECTED)
  )
}
