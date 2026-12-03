/**
 * RA-495. The "Related change applications" on the Duly make page: every
 * work item from the same submission, the one being duly made included, in
 * management-be's order (application reference), so the caseworker can see
 * the whole payment (user decision 2026-11-18). management-be matches them
 * on the submission reference. Shown for a type that declares
 * `standardLifecycle.relatedWorkItems`, a submission of one included, as
 * the Related change applications tab lists it (user, 2026-12-03, RA-797
 * AC4).
 *
 * Read-only: reference, site, type, charge and current status, each row
 * built as on the Related change applications tab (RA-770). A failed read
 * never blocks duly making; the page says the list could not be loaded.
 *
 * RA-782 / RA-659. The same read says whether the work item takes a payment
 * date (`takesPaymentDate`, from its charge), so management-be, which
 * refuses a date it does not take, decides it once. It is read for every
 * type, whether or not it lists related work items. `takesPaymentDate(typeId)`
 * is only the fallback, for when management-be's answer is not to hand.
 */

import { getDulyMakeDetails } from '#/server/common/helpers/backend-api/backend-api.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'
import { relatedWorkItemRow } from '#/server/routes/work-items/related-requests.js'

import { getStandardLifecycle, takesPaymentDate } from '../lifecycle.js'

const logger = createLogger()

/**
 * @param {object} args
 * @param {string} args.typeId the type whose Duly make page is rendering
 * @param {string} args.workItemId
 * @param {object|null} args.user
 * @returns {Promise<{ relatedWorkItems: null | { unavailable: true } | { rows: object[] }, takesPaymentDate: boolean, cardPayment?: object | null }>}
 *   `relatedWorkItems` is null when the type does not list related work items.
 *   `cardPayment` is the card payment GOV.UK Pay confirmed (RA-720), null when
 *   there is none; it is absent when management-be was not asked or did not answer
 */
export async function loadDulyMakeDetails({ typeId, workItemId, user }) {
  const fallback = takesPaymentDate(typeId)
  const listsRelated = getStandardLifecycle(typeId)?.relatedWorkItems === true

  const result = await getDulyMakeDetails({ workItemId, user })
  if (!result?.ok) {
    logger.warn(
      { workItemId, typeId, status: result?.status, error: result?.error },
      'Duly make details could not be loaded for duly making'
    )
    return {
      relatedWorkItems: listsRelated ? { unavailable: true } : null,
      takesPaymentDate: fallback
    }
  }

  const details = result.details ?? {}
  return {
    relatedWorkItems: listsRelated
      ? relatedRows(details.relatedWorkItems ?? [])
      : null,
    takesPaymentDate:
      typeof details.takesPaymentDate === 'boolean'
        ? details.takesPaymentDate
        : fallback,
    // RA-720: a card payment GOV.UK Pay confirmed, when there is one.
    cardPayment: details.cardPayment ?? null
  }
}

function relatedRows(related) {
  return { rows: related.map(relatedWorkItemRow) }
}
