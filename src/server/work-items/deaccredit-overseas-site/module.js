import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { describeCardSite } from '../core/ors-card-site.js'
import { buildDeaccreditOverseasSiteSummary } from '#/server/routes/deaccredit-overseas-site/application-summary.js'
import { buildDeaccreditOverseasSiteHeader } from '#/server/routes/deaccredit-overseas-site/case-header.js'
import {
  ACCREDITATION_SUMMARY_TAB_KEY,
  APPLICATION_HISTORY_TAB_KEY,
  APPLICATION_SUMMARY_TAB_KEY,
  RELATED_REQUESTS_TAB_KEY
} from '#/server/routes/work-items/case-header.js'

const DETAIL_TEMPLATE_V1 = 'deaccredit-overseas-site/detail-v1'

/**
 * RA-813. ORS withdrawal work item module: an operator's request to withdraw
 * an overseas reprocessing site from their accreditation. Mirrors
 * management-be's `DeaccreditOverseasSiteType`: an in-year change on the
 * Standard workflow, one work item per site, never charged.
 *
 * Its card and tabs are add-ORS's; its header is the update-ORS layout
 * (reference, location) with the charge "-"; its Application summary shows
 * the ORS and its interim sites read-only.
 *
 * It opts into the shared Standard lifecycle. Duly make takes a mandatory
 * payment date (Q3) and shows the charge and payment reference as "-". An
 * approval takes the date the ORS leaves the accreditation (Q6). There is no
 * Query action (Q1).
 */
export const deaccreditOverseasSiteType = {
  id: 'deaccredit-overseas-site',
  displayName: 'ORS withdrawal',
  category: IN_YEAR_CHANGE_CATEGORY,
  // management-be's `DeaccreditOverseasSiteType` keeps the default template
  // version. Keep the two in lock-step.
  templateVersion: 'v1',
  initialState: standardWorkflow.initialState,
  states: standardWorkflow.states,
  transitions: standardWorkflow.transitions,
  buildCaseHeader: buildDeaccreditOverseasSiteHeader,
  caseTabs: [
    APPLICATION_SUMMARY_TAB_KEY,
    ACCREDITATION_SUMMARY_TAB_KEY,
    RELATED_REQUESTS_TAB_KEY,
    APPLICATION_HISTORY_TAB_KEY
  ],
  // A withdrawal is of an ORS already on an accreditation.
  hasAccreditation: () => true,
  buildApplicationSummary: buildDeaccreditOverseasSiteSummary,
  describeCardSite,
  cardAlwaysShowsSubmittedOn: true,
  standardLifecycle: {
    // AC4a: never charged, so no charge and no payment reference ("-"), while
    // the payment date is still taken.
    readPaymentDetails: () => null,
    // Q2: every item in the same operator request.
    relatedWorkItems: true,
    // Q6: an approval names the date the ORS leaves the accreditation.
    effectiveDate: true,
    // Provisional copy: not in the design, pending content design review.
    contactConfirmedBanners: {
      approved: {
        title: 'Applicant contacted',
        text: 'The applicant has been contacted and the overseas reprocessing site has been withdrawn from their accreditation.'
      },
      rejected: {
        title: 'Applicant contacted',
        text: 'The applicant has been contacted and the overseas reprocessing site stays on their accreditation.'
      }
    }
  }
}

export const deaccreditOverseasSiteModule = {
  type: deaccreditOverseasSiteType,
  async register(server) {
    registerModuleDetailTemplates(deaccreditOverseasSiteType.id, {
      v1: DETAIL_TEMPLATE_V1
    })
    server.route(buildStandardLifecycleRoutes(deaccreditOverseasSiteType.id))
  }
}
