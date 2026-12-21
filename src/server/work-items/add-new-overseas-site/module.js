import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { buildOrsContinueReviewRoutes } from '../core/continue-review/ors-routes.js'
import { ADD_NEW_OVERSEAS_SITE_TYPE_ID } from './type-id.js'
import { describeCardSite } from '../core/ors-card-site.js'
import { describeOrsRequestType } from '../core/ors-request-type.js'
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
 * has the ORS case header (reference and site; "-" for the charge
 * and payment date, the Registration number in place of the Accreditation
 * number), and the four ORS tabs (RA-797): the Application summary lists the
 * requested details only, and the Accreditation summary shows no
 * accreditation (`hasAccreditation` false), only its registration-only text.
 *
 * RA-667. A "New approved ORS" (its site's `selected` flag true) is also
 * added to the accreditation, so it is charged as an add-ORS is: its header
 * has the Accreditation number and its own charge and payment date, its Duly
 * make page shows its charge and payment reference, and its Application
 * summary adds the accreditation answers and BES evidence. Its Accreditation
 * summary shows the accreditation it joins (`hasAccreditation` true).
 *
 * RA-667 task 013. Both kinds are queried as an add-ORS is (RA-698): the
 * Query link and Continue review (`applyAddOverseasSiteViewModel`), the
 * reason-only query, and the operator's response above the Application
 * summary.
 */
export const addNewOverseasSiteType = {
  id: ADD_NEW_OVERSEAS_SITE_TYPE_ID,
  // RA-681. Kept in step with management-be's `AddNewOverseasSiteType`.
  // `describeRequestType` labels each item from its site's `selected` flag,
  // ready for RA-667's "New approved ORS".
  displayName: 'New registered ORS',
  describeRequestType,
  category: IN_YEAR_CHANGE_CATEGORY,
  // Mirrors management-be's `AddNewOverseasSiteType.TemplateVersion` (v2 since
  // RA-884). Keep the two in lock-step: an unregistered version falls back to
  // the generic detail page.
  templateVersion: 'v2',
  initialState: standardWorkflow.initialState,
  states: standardWorkflow.states,
  transitions: standardWorkflow.transitions,
  buildCaseHeader: (args) => {
    const approved = isNewApprovedOrs(args.workItem?.payload)
    return buildOrsCaseHeader(args, {
      charged: approved,
      registrationOnly: !approved
    })
  },
  caseTabs: [
    APPLICATION_SUMMARY_TAB_KEY,
    ACCREDITATION_SUMMARY_TAB_KEY,
    RELATED_REQUESTS_TAB_KEY,
    APPLICATION_HISTORY_TAB_KEY
  ],
  // A new registered ORS belongs to no accreditation. RA-667: a new approved
  // ORS joins one, which its Accreditation summary shows.
  hasAccreditation: (payload) => isNewApprovedOrs(payload),
  buildApplicationSummary: buildAddNewOverseasSiteSummary,
  describeCardSite,
  cardAlwaysShowsSubmittedOn: true,
  standardLifecycle: {
    // RA-667: a new approved ORS's charge is its site's own and its payment
    // reference the whole request's, as add-ORS's. A new registered ORS has
    // none: Duly make asks it for no payment date because its charge is 0.
    readPaymentDetails: (workItem) =>
      isNewApprovedOrs(workItem?.payload)
        ? {
            chargePence: workItem.payload.site.chargePence,
            paymentReference: workItem.payload.paymentReference
          }
        : null,
    // A New registered ORS's grant takes effect from the grant date (contact
    // confirmed); the caseworker enters no date. RA-667: a New approved ORS is
    // approved onto the accreditation from the Valid from date the caseworker
    // enters on approval, as an add-ORS is.
    effectiveDate: (workItem) => isNewApprovedOrs(workItem?.payload),
    // RA-932 section 4: once granted, the Application approval section.
    approvalSummary: true,
    // Provisional copy: not in the design, pending content design review.
    // RA-667: a New approved ORS is added to the accreditation too.
    contactConfirmedBanners: (workItem) =>
      isNewApprovedOrs(workItem?.payload)
        ? NEW_APPROVED_ORS_BANNERS
        : NEW_REGISTERED_ORS_BANNERS
  }
}

const APPLICANT_CONTACTED = 'Applicant contacted'

const NEW_REGISTERED_ORS_BANNERS = Object.freeze({
  approved: {
    title: APPLICANT_CONTACTED,
    text: 'The applicant has been contacted and the overseas reprocessing site has been added to their registration.'
  },
  rejected: {
    title: APPLICANT_CONTACTED,
    text: 'The applicant has been contacted and the overseas reprocessing site has not been added to their registration.'
  }
})

const NEW_APPROVED_ORS_BANNERS = Object.freeze({
  approved: {
    title: APPLICANT_CONTACTED,
    text: 'The applicant has been contacted and the overseas reprocessing site has been added to their registration and accreditation.'
  },
  rejected: {
    title: APPLICANT_CONTACTED,
    text: 'The applicant has been contacted and the overseas reprocessing site has not been added to their registration or accreditation.'
  }
})

/**
 * RA-667: a new ORS the operator is adding to their accreditation.
 *
 * @param {object} payload work item payload
 * @returns {boolean}
 */
export function isNewApprovedOrs(payload) {
  return payload?.site?.selected === true
}

/**
 * The request type label: "New approved ORS" or "New registered ORS".
 *
 * @param {object} payload work item payload
 * @returns {string}
 */
function describeRequestType(payload) {
  return describeOrsRequestType('New', payload)
}

export const addNewOverseasSiteModule = {
  type: addNewOverseasSiteType,
  async register(server) {
    registerModuleDetailTemplates(addNewOverseasSiteType.id, {
      v1: DETAIL_TEMPLATE_V1,
      // RA-884 (management-be v2) added the non-caller-invocable
      // `duly-make-during-query` and `close-query-for-determination`
      // transitions (`core/standard-workflow.js`). Neither is ever offered
      // as an action, and the queried Duly make / Make determination CTAs are
      // gated by `originStateId` whatever the version, so the page asserts
      // nothing new: it reuses the previous template, as add-ORS v2 did.
      v2: DETAIL_TEMPLATE_V1
    })
    server.route([
      ...buildStandardLifecycleRoutes(addNewOverseasSiteType.id),
      ...buildOrsContinueReviewRoutes(addNewOverseasSiteType.id)
    ])
  }
}
