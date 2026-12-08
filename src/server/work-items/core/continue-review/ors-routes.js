/**
 * RA-698. ORS continue-review: the way out of `updated` once the operator
 * has answered a query. Reuses the re-accreditation controller (body-less
 * POST, PRG redirect to the detail page); only the backend call differs: the
 * type-less `POST /work-items/{id}/continue-review`.
 *
 * RA-667: add-ORS and new ORS each register it under their own type id. In
 * core, as both modules use it and no module depends on another.
 */

import { requireStandard } from '#/server/common/helpers/auth/auth-scopes.js'
import { continueReviewWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'

import { makeContinueReviewController } from './controller.js'
import { createContinueReviewService } from './service.js'

/**
 * @param {string} typeId the ORS type the route is mounted under
 */
export function buildOrsContinueReviewRoutes(typeId) {
  return [
    {
      method: 'POST',
      path: `/work-items/${typeId}/{id}/continue-review`,
      options: {
        ...requireStandard,
        payload: {
          parse: true,
          allow: 'application/x-www-form-urlencoded',
          maxBytes: 10 * 1024
        }
      },
      ...makeContinueReviewController({
        service: createContinueReviewService({
          continueReview: (args) => continueReviewWorkItem(args)
        })
      })
    }
  ]
}
