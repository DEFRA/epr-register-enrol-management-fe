/**
 * RA-698. Add-ORS continue-review: the way out of `updated` once the operator
 * has answered a query. Reuses the re-accreditation controller (body-less
 * POST, PRG redirect to the detail page); only the backend call differs: the
 * type-less `POST /work-items/{id}/continue-review`.
 *
 * RA-667: a new ORS registers the same route under its own type id.
 */

import { requireStandard } from '#/server/common/helpers/auth/auth-scopes.js'
import { continueReviewWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'

import { makeContinueReviewController } from '../core/continue-review/controller.js'
import { createContinueReviewService } from '../core/continue-review/service.js'
import { ADD_OVERSEAS_SITE_TYPE_ID } from './type-id.js'

export function buildAddOverseasSiteContinueReviewRoutes(
  typeId = ADD_OVERSEAS_SITE_TYPE_ID
) {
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
