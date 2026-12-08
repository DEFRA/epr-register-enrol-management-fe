/**
 * po9.31. Is approval blocked on the Make determination page because the
 * operator's accreditation is no longer Approved?
 *
 * A change that adds to or changes an accreditation (a New approved ORS, an
 * add-ORS, an ORS update or withdrawal: every type whose `hasAccreditation`
 * says this case has one) can only be granted on an Approved accreditation.
 * The operator backend refuses a stale one at confirm contact, which is too
 * late for the caseworker to choose otherwise, so the page asks first.
 *
 * The status is read live, through the same management-be read the
 * Accreditation summary tab uses (RA-769): it answers 404 when the
 * accreditation is not found or not Approved. Nothing is copied onto the
 * case, so the answer is as current as the page load.
 *
 * Only a 404 blocks. A read that fails (unavailable, timed out, unusable) is
 * not evidence the accreditation went stale, so approval stays open and the
 * operator backend's own refusal at confirm contact remains the backstop.
 */

import { getAccreditationSummary } from '#/server/common/helpers/backend-api/backend-api.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'
import { getWorkItemType } from '#/server/work-items/core/registry.js'

// Placeholder copy, pending a content review (see bd).
export const APPROVAL_BLOCKED_MESSAGE =
  "You can't approve this application because the operator's accreditation is no longer approved. You can still refuse it."

const logger = createLogger()

/**
 * @param {object} args
 * @param {string} args.typeId the type whose page asks
 * @param {object} args.workItem the raw work item
 * @param {object|null} args.user
 * @returns {Promise<boolean>} true when approval must be blocked
 */
export async function isApprovalBlocked({ typeId, workItem, user }) {
  const hasAccreditation =
    getWorkItemType(typeId)?.hasAccreditation?.(workItem?.payload) === true
  if (!hasAccreditation) {
    return false
  }

  const read = await getAccreditationSummary({ workItemId: workItem.id, user })
  if (read?.ok) {
    return false
  }
  if (read?.status === statusCodes.notFound) {
    logger.info(
      { workItemId: workItem.id, typeId },
      'Approval blocked: the accreditation is no longer Approved'
    )
    return true
  }
  logger.warn(
    { workItemId: workItem.id, status: read?.status, error: read?.error },
    'Could not read the accreditation status; approval left open'
  )
  return false
}
