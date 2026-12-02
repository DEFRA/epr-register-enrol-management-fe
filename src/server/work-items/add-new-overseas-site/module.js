import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { describeCardSite } from '../core/ors-card-site.js'
import { buildOrsCaseHeader } from '#/server/routes/work-items/ors-case-header.js'
import {
  APPLICATION_HISTORY_TAB_KEY,
  RELATED_REQUESTS_TAB_KEY
} from '#/server/routes/work-items/case-header.js'

// The ORS detail layout with no Application summary yet: RA-659 task 006
// fills it with the requested ORS details.
const DETAIL_TEMPLATE_V1 = 'add-new-overseas-site/detail-v1'

/**
 * RA-659 / RA-796. "New registered ORS" work item module: an operator's
 * request to add a brand-new overseas reprocessing site to their
 * registration. Mirrors management-be's `AddNewOverseasSiteType`: an in-year
 * change on the Standard workflow, one work item per site, sharing the
 * IYC-ORS series, never charged and belonging to no accreditation.
 *
 * The Applications list card is the ORS card (RA-796 AC4): the site name and
 * ORS id as its site line and "Submitted on" in every state. Its detail page
 * has the ORS case header (reference, site and location; "-" for the charge
 * and payment date), and the Related change requests and Application history
 * tabs. Its Application summary and Accreditation summary come with the
 * caseworker's review (RA-797, task 006).
 */
export const addNewOverseasSiteType = {
  id: 'add-new-overseas-site',
  // RA-681. Kept in step with management-be's `AddNewOverseasSiteType`.
  // `describeRequestType` labels each item from its site's `selected` flag,
  // ready for RA-667's "New approved ORS".
  displayName: 'New registered ORS',
  describeRequestType,
  category: IN_YEAR_CHANGE_CATEGORY,
  // management-be's type keeps the default template version.
  templateVersion: 'v1',
  initialState: standardWorkflow.initialState,
  states: standardWorkflow.states,
  transitions: standardWorkflow.transitions,
  buildCaseHeader: (args) =>
    buildOrsCaseHeader(args, {
      withReferenceAndLocation: true,
      charged: false
    }),
  caseTabs: [RELATED_REQUESTS_TAB_KEY, APPLICATION_HISTORY_TAB_KEY],
  // A new registered ORS belongs to no accreditation.
  hasAccreditation: () => false,
  describeCardSite,
  cardAlwaysShowsSubmittedOn: true,
  standardLifecycle: {
    // The Duly make page lists every work item from the same submission.
    relatedWorkItems: true,
    // A grant takes effect from the date it was determined; the caseworker
    // enters no date. Nothing is paid, so there are no payment details.
    effectiveDate: false
  }
}

/**
 * The request type label for a new ORS: "New registered ORS" unless its site
 * is explicitly selected (RA-667's "New approved ORS").
 *
 * @param {object} payload work item payload
 * @returns {string}
 */
function describeRequestType(payload) {
  return payload?.site?.selected === true
    ? 'New approved ORS'
    : 'New registered ORS'
}

export const addNewOverseasSiteModule = {
  type: addNewOverseasSiteType,
  async register(server) {
    registerModuleDetailTemplates(addNewOverseasSiteType.id, {
      v1: DETAIL_TEMPLATE_V1
    })
    server.route(buildStandardLifecycleRoutes(addNewOverseasSiteType.id))
  }
}
