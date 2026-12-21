import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { describeCardSite } from '../core/ors-card-site.js'
import { buildWithdrawOverseasSiteSummary } from '#/server/routes/withdraw-overseas-site/application-summary.js'
import { buildWithdrawOverseasSiteHeader } from '#/server/routes/withdraw-overseas-site/case-header.js'
import {
  ACCREDITATION_SUMMARY_TAB_KEY,
  APPLICATION_HISTORY_TAB_KEY,
  APPLICATION_SUMMARY_TAB_KEY,
  RELATED_REQUESTS_TAB_KEY
} from '#/server/routes/work-items/case-header.js'

const DETAIL_TEMPLATE_V1 = 'withdraw-overseas-site/detail-v1'

/**
 * RA-813. ORS withdrawal work item module: an operator's request to withdraw
 * an overseas reprocessing site from their accreditation. Mirrors
 * management-be's `WithdrawOverseasSiteType`: an in-year change on the
 * Standard workflow, one work item per site, never charged.
 *
 * Its card and tabs are add-ORS's; its header is the update-ORS layout
 * (reference, location) with the charge "-"; its Application summary shows
 * the ORS and its interim sites read-only.
 *
 * It opts into the shared Standard lifecycle. As for the ORS update, Duly make
 * takes no payment date (RA-813 AC4) and shows the charge and payment
 * reference as "-"; the SLA clock starts when it is duly made. An
 * approval takes the date the ORS leaves the accreditation (Q6), which
 * RA-812 calls its "Valid to date", and goes straight on to Confirm applicant
 * contact. There is no Query action (Q1).
 */
export const withdrawOverseasSiteType = {
  id: 'withdraw-overseas-site',
  displayName: 'Withdraw approved ORS',
  category: IN_YEAR_CHANGE_CATEGORY,
  // Mirrors management-be's `WithdrawOverseasSiteType.TemplateVersion` (v2
  // since RA-884). Keep the two in lock-step: an unregistered version falls
  // back to the generic detail page.
  templateVersion: 'v2',
  initialState: standardWorkflow.initialState,
  states: standardWorkflow.states,
  transitions: standardWorkflow.transitions,
  buildCaseHeader: buildWithdrawOverseasSiteHeader,
  caseTabs: [
    APPLICATION_SUMMARY_TAB_KEY,
    ACCREDITATION_SUMMARY_TAB_KEY,
    RELATED_REQUESTS_TAB_KEY,
    APPLICATION_HISTORY_TAB_KEY
  ],
  // A withdrawal is of an ORS already on an accreditation.
  hasAccreditation: () => true,
  buildApplicationSummary: buildWithdrawOverseasSiteSummary,
  describeCardSite,
  cardAlwaysShowsSubmittedOn: true,
  standardLifecycle: {
    // AC4: never charged, so no `readPaymentDetails`: Duly make shows "-" for
    // the charge and payment reference and takes no payment date (as for the
    // ORS update; management-be's `takesPaymentDate` follows its charge of 0).
    // Q6: an approval names the date the ORS leaves the accreditation.
    effectiveDate: true,
    // RA-813: the date is when the ORS leaves the accreditation, not when it
    // is accredited from.
    effectiveDateLabel: 'Valid to date',
    // RA-812 AC04 (RA-812 decision 3): an approval goes straight on to
    // Confirm applicant contact.
    confirmContactAfterApproval: true,
    // RA-812 AC09: a refusal clears a date typed while Approved was chosen.
    clearDateOnRefusal: true,
    // RA-812 / RA-932 AC11: once granted, the Application approval section,
    // with the Valid to date. RA-932 AC10: the pending-contact banners are
    // the default "Application approved" / "Application refused", as every
    // type's.
    approvalSummary: true,
    // RA-932 AC11: the approval's copy says the site has left the
    // accreditation. The refusal's is provisional: not in the design,
    // pending content design review.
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

export const withdrawOverseasSiteModule = {
  type: withdrawOverseasSiteType,
  async register(server) {
    registerModuleDetailTemplates(withdrawOverseasSiteType.id, {
      v1: DETAIL_TEMPLATE_V1,
      // RA-884 (management-be v2) added the non-caller-invocable
      // `duly-make-during-query` and `close-query-for-determination`
      // transitions (`core/standard-workflow.js`). Neither is ever offered
      // as an action, and the queried Duly make / Make determination CTAs are
      // gated by `originStateId` whatever the version, so the page asserts
      // nothing new: it reuses the previous template, as add-ORS v2 did.
      v2: DETAIL_TEMPLATE_V1
    })
    server.route(buildStandardLifecycleRoutes(withdrawOverseasSiteType.id))
  }
}
