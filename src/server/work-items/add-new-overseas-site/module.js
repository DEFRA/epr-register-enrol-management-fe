import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { describeCardSite } from '../core/ors-card-site.js'
import { buildOrsCaseHeader } from '#/server/routes/work-items/ors-case-header.js'
import { buildAddNewOverseasSiteSummary } from '#/server/routes/add-new-overseas-site/application-summary.js'
import {
  ACCREDITATION_SUMMARY_TAB_KEY,
  APPLICATION_HISTORY_TAB_KEY,
  APPLICATION_SUMMARY_TAB_KEY,
  RELATED_REQUESTS_TAB_KEY
} from '#/server/routes/work-items/case-header.js'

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
 * and payment date, the Registration number in place of the Accreditation
 * number), and the four ORS tabs (RA-797): the Application summary lists the
 * requested details only, and the Accreditation summary shows no
 * accreditation (`hasAccreditation` false), only its registration-only text.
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
      charged: false,
      registrationOnly: true
    }),
  caseTabs: [
    APPLICATION_SUMMARY_TAB_KEY,
    ACCREDITATION_SUMMARY_TAB_KEY,
    RELATED_REQUESTS_TAB_KEY,
    APPLICATION_HISTORY_TAB_KEY
  ],
  // A new registered ORS belongs to no accreditation.
  hasAccreditation: () => false,
  buildApplicationSummary: buildAddNewOverseasSiteSummary,
  describeCardSite,
  cardAlwaysShowsSubmittedOn: true,
  standardLifecycle: {
    // The Duly make page lists every work item from the same submission.
    relatedWorkItems: true,
    // A grant takes effect from the grant date (contact confirmed); the
    // caseworker enters no date. Nothing is paid, so there are no payment
    // details: Duly make asks for no payment date because the charge is 0.
    effectiveDate: false,
    // Provisional copy: not in the design, pending content design review.
    contactConfirmedBanners: {
      approved: {
        title: 'Applicant contacted',
        text: 'The applicant has been contacted and the overseas reprocessing site has been added to their registration.'
      },
      rejected: {
        title: 'Applicant contacted',
        text: 'The applicant has been contacted and the overseas reprocessing site has not been added to their registration.'
      }
    }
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
