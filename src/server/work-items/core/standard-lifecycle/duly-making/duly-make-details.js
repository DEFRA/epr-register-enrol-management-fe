/**
 * RA-782 / RA-659. What the Duly make page needs from management-be's
 * `GET /work-items/{id}/duly-make`: whether the work item takes a payment
 * date (`takesPaymentDate`, from its own charge; management-be refuses a
 * date it does not take, so it decides once) and, RA-720, the card payment
 * GOV.UK Pay confirmed.
 *
 * RA-893. There is no fallback guessed from the type: when management-be
 * can't say, the page can't know whether to ask for a date, so the caller
 * shows an error rather than the form. The page also no longer lists the
 * other work items from the same submission (the Related change applications
 * tab does).
 */

import { getDulyMakeDetails } from '#/server/common/helpers/backend-api/backend-api.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'

const logger = createLogger()

/**
 * @param {object} args
 * @param {string} args.typeId the type whose Duly make page is rendering
 * @param {string} args.workItemId
 * @param {object|null} args.user
 * @returns {Promise<{ takesPaymentDate: boolean, cardPayment: object | null } | null>}
 *   null when management-be did not answer, or answered without saying
 *   whether a payment date is taken. `cardPayment` is null when there is none.
 */
export async function loadDulyMakeDetails({ typeId, workItemId, user }) {
  const result = await getDulyMakeDetails({ workItemId, user })
  const details = result?.ok ? result.details : null
  if (typeof details?.takesPaymentDate !== 'boolean') {
    logger.warn(
      { workItemId, typeId, status: result?.status, error: result?.error },
      'Duly make details could not be loaded for duly making'
    )
    return null
  }

  return {
    takesPaymentDate: details.takesPaymentDate,
    cardPayment: details.cardPayment ?? null
  }
}
