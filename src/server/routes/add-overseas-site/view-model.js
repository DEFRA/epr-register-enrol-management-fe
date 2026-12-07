import { isOrsQueryType } from '#/server/work-items/add-overseas-site/type-id.js'
import {
  canQueryWorkItem,
  isContinueReviewState,
  isPreDulyMadeWaypoint
} from '#/server/routes/work-items/re-accreditation-cta.js'

/**
 * RA-698. The add-ORS detail page's query affordances, layered onto the
 * decorated work item as re-accreditation's view model does for its own:
 *
 *  - `canQuery`: the "Query" link, in submitted, duly-made and
 *    assessment (the Standard workflow's `query-during-*` states).
 *  - `canContinueReview` + `continueReviewHref`: the CTA out of `updated`,
 *    once the operator has answered. Not offered for an item queried before
 *    it was duly made (RA-454): Duly make is the only way on there.
 *
 * Both read the RAW backend DTO (`source`), as the routes do, so a button
 * never disagrees with the URL behind it. Any other type is returned as is.
 *
 * RA-667: a new ORS (approved or registered) has the same affordances, its
 * Continue review posting to its own type's route.
 */
export function applyAddOverseasSiteViewModel({
  workItem,
  source = workItem,
  route
}) {
  if (!isOrsQueryType(workItem.typeId)) {
    return workItem
  }
  return {
    ...workItem,
    canQuery: canQueryWorkItem(source, { route }),
    queryHref: `/work-items/${encodeURIComponent(workItem.id)}/query`,
    canContinueReview:
      isContinueReviewState(source?.stateId) &&
      !isPreDulyMadeWaypoint(source?.originStateId),
    continueReviewHref: `/work-items/${workItem.typeId}/${encodeURIComponent(workItem.id)}/continue-review`
  }
}
