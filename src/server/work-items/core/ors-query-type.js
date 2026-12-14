import { ADD_OVERSEAS_SITE_TYPE_ID } from '../add-overseas-site/type-id.js'
import { ADD_NEW_OVERSEAS_SITE_TYPE_ID } from '../add-new-overseas-site/type-id.js'

// RA-856. management-be's `UpdateOverseasSiteType` id (no module type-id file).
export const UPDATE_OVERSEAS_SITE_TYPE_ID = 'update-overseas-site'

/**
 * RA-667. The ORS types queried as an add-ORS is (RA-698): one ORS per work
 * item, a reason-only query, the operator's response and Continue review. A
 * new ORS (approved or registered) joins add-ORS, and so does RA-856's
 * update of an approved or registered ORS. In core, as no module
 * depends on another.
 */
export const ORS_QUERY_TYPE_IDS = new Set([
  ADD_OVERSEAS_SITE_TYPE_ID,
  ADD_NEW_OVERSEAS_SITE_TYPE_ID,
  UPDATE_OVERSEAS_SITE_TYPE_ID
])

/**
 * @param {string | undefined} typeId
 * @returns {boolean} whether the type is queried as an add-ORS is
 */
export function isOrsQueryType(typeId) {
  return ORS_QUERY_TYPE_IDS.has(typeId)
}
