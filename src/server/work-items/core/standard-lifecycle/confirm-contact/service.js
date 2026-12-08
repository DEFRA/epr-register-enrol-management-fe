/**
 * Standard-lifecycle confirm-contact service (RA-527, step 2 of the two-step
 * determination; shared since RA-495).
 *
 * One method, one backend call. The determination was made at step 1; this
 * is what applies it, once the regulator has contacted the applicant.
 * management-be pushes the final status to the operator journey first and
 * writes nothing if that fails, so a failure here means nothing changed and
 * the regulator can simply try again.
 *
 * Result shape — controllers branch on `outcome` rather than parsing HTTP
 * status codes:
 *  - { ok: true, workItem }   on success, including the backend's idempotent
 *    replay for an item already applied.
 *  - { ok: false, outcome, status?, errorCode, message }
 *
 * po9.31: `errorCode` is {@link OPERATOR_JOURNEY_REFUSED} when the operator
 * journey refused the change for its record's current state. Nothing changed,
 * but unlike every other failure a retry cannot succeed. Null otherwise.
 *
 * Constructor takes a lazy backend-client getter so tests can stub the call
 * without mocking `undici`.
 */

import { toOutcome } from '../../backend-outcome.js'
import { lifecycleBackendCall } from '../lifecycle.js'

/** management-be's `errorCode` for a change the operator journey refused (po9.31). */
export const OPERATOR_JOURNEY_REFUSED = 'operator-journey-refused'

/**
 * @param {object} options
 * @param {string} [options.typeId] the type whose backend call to use
 *   (`standardLifecycle.backend.confirmContact`, else the type-less endpoint)
 * @param {Function} [options.confirmContact] overrides the type's call
 */
export function createConfirmContactService({
  typeId,
  confirmContact = (args) =>
    lifecycleBackendCall(typeId, 'confirmContact')(args)
} = {}) {
  return {
    /**
     * Confirm the applicant has been contacted about the determination,
     * which applies it.
     */
    async confirmApplicantContact({ workItemId, user = null }) {
      if (typeof workItemId !== 'string' || workItemId.trim() === '') {
        throw new Error('workItemId must be a non-empty string')
      }

      const result = await confirmContact({ workItemId, user })

      if (result.ok) {
        return { ok: true, workItem: result.workItem }
      }

      return {
        ok: false,
        outcome: toOutcome(result.reason),
        status: result.status,
        errorCode: result.errorCode ?? null,
        message: result.message ?? 'Confirming applicant contact failed'
      }
    }
  }
}
