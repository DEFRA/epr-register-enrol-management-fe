import { ADD_NEW_OVERSEAS_SITE_TYPE_ID } from '../add-new-overseas-site/type-id.js'

/**
 * The add-ORS type id. Kept apart from `module.js`, which pulls in the type's
 * routes and controllers, so they can name it without an import cycle.
 */
export const ADD_OVERSEAS_SITE_TYPE_ID = 'add-overseas-site'

/**
 * RA-667. The ORS types queried as an add-ORS is (RA-698): one ORS per work
 * item, a reason-only query, the operator's response and Continue review. A
 * new ORS (approved or registered) joins add-ORS.
 */
export const ORS_QUERY_TYPE_IDS = new Set([
  ADD_OVERSEAS_SITE_TYPE_ID,
  ADD_NEW_OVERSEAS_SITE_TYPE_ID
])

/**
 * @param {string | undefined} typeId
 * @returns {boolean} whether the type is queried as an add-ORS is
 */
export function isOrsQueryType(typeId) {
  return ORS_QUERY_TYPE_IDS.has(typeId)
}
