import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { CONTACT_CONFIRMED_TITLE } from '../core/standard-lifecycle/lifecycle.js'
import { buildOrsContinueReviewRoutes } from '../core/continue-review/ors-routes.js'
import { buildUpdateOverseasSiteSummary } from '#/server/routes/update-overseas-site/application-summary.js'
import { buildUpdateOverseasSiteHeader } from '#/server/routes/update-overseas-site/case-header.js'
import { describeCardSite } from '../core/ors-card-site.js'
import {
  describeOrsRequestType,
  isApprovedOrs
} from '../core/ors-request-type.js'
import {
  ACCREDITATION_SUMMARY_TAB_KEY,
  APPLICATION_HISTORY_TAB_KEY,
  APPLICATION_SUMMARY_TAB_KEY,
  RELATED_REQUESTS_TAB_KEY
} from '#/server/routes/work-items/case-header.js'

const DETAIL_TEMPLATE_V1 = 'update-overseas-site/detail-v1'
const DETAIL_TEMPLATE_V2 = 'update-overseas-site/detail-v2'

/**
 * RA-767 / RA-782. ORS update work item module: an operator's request to
 * change the details of an overseas reprocessing site already on their
 * accreditation, including its interim sites. Mirrors management-be's
 * `UpdateOverseasSiteType` (RA-682): an in-year change on the Standard
 * workflow, one work item per site, never charged.
 *
 * Its card, header and tabs are add-ORS's: the card's site line is the site
 * name and ORS id, the header has the add-ORS layout (plus the application reference and
 * the site's location, and "-" for the charge and payment date),
 * and the tabs are Application summary, Accreditation summary, Related change
 * requests and Application history. The Application summary compares the
 * ORS's current details with the requested ones (`buildApplicationSummary`).
 *
 * It opts into the shared Standard lifecycle with management-be's type-less
 * endpoints. Unlike add-ORS: no payment date at Duly make (nothing is paid,
 * and management-be refuses one), and no valid from date at determination
 * (a change to an ORS changes neither its status nor when it was accredited
 * from; user, 2026-11-27).
 */
export const updateOverseasSiteType = {
  id: 'update-overseas-site',
  // The type's own name, kept in step with management-be. Each item is
  // labelled by `describeRequestType`.
  displayName: 'Update ORS',
  // RA-681. Names the ORS "approved" or "registered", the operator site's
  // own status tags, from the site's `selected` flag.
  describeRequestType,
  category: IN_YEAR_CHANGE_CATEGORY,
  // management-be's `UpdateOverseasSiteType` is v3 (RA-856's v2 added the
  // regulator query; RA-884's v3 duly making and determination whilst queried). Keep the two in lock-step: an unregistered version falls
  // back to the generic detail page.
  templateVersion: 'v3',
  initialState: standardWorkflow.initialState,
  states: standardWorkflow.states,
  transitions: standardWorkflow.transitions,
  buildCaseHeader: buildUpdateOverseasSiteHeader,
  caseTabs: [
    APPLICATION_SUMMARY_TAB_KEY,
    ACCREDITATION_SUMMARY_TAB_KEY,
    RELATED_REQUESTS_TAB_KEY,
    APPLICATION_HISTORY_TAB_KEY
  ],
  // RA-932. An approved ORS's update is to an ORS on an accreditation, so
  // there is one to summarise. A registered ORS's update is of the
  // registration, whether or not the operator is accredited, so there is
  // none: the same rule as the case header's registration number (RA-683).
  hasAccreditation: (payload) => isUpdateOfApprovedOrs(payload),
  buildApplicationSummary: buildUpdateOverseasSiteSummary,
  describeCardSite,
  cardAlwaysShowsSubmittedOn: true,
  standardLifecycle: {
    // No valid from date: the ORS keeps the date it was accredited from.
    effectiveDate: false,
    // RA-932 section 4: once granted, the Application approval section.
    approvalSummary: true,
    // RA-782 AC4 / RA-682 AC05: nothing is paid, so there are no payment
    // details to read (no `readPaymentDetails`). Duly make asks for no
    // payment date and shows the charge and payment reference as "-" because
    // the charge is 0 (RA-659: management-be's `takesPaymentDate`).
    // RA-948 AC8: an approved ORS's update is to the accreditation, a
    // registered ORS's to the registration, as the request type label reads.
    contactConfirmedBanners: (workItem) =>
      isUpdateOfApprovedOrs(workItem?.payload)
        ? UPDATE_APPROVED_ORS_BANNERS
        : UPDATE_REGISTERED_ORS_BANNERS
  }
}

const UPDATE_REGISTERED_ORS_BANNERS = Object.freeze({
  approved: {
    title: CONTACT_CONFIRMED_TITLE,
    text: 'The applicant has been contacted. The overseas reprocessing site details have been updated on their registration.'
  },
  rejected: {
    title: CONTACT_CONFIRMED_TITLE,
    text: 'The applicant has been contacted. The overseas reprocessing site details have not been updated on their registration.'
  }
})

const UPDATE_APPROVED_ORS_BANNERS = Object.freeze({
  approved: {
    title: CONTACT_CONFIRMED_TITLE,
    text: 'The applicant has been contacted. The overseas reprocessing site details have been updated on their accreditation.'
  },
  rejected: {
    title: CONTACT_CONFIRMED_TITLE,
    text: 'The applicant has been contacted. The overseas reprocessing site details have not been updated on their accreditation.'
  }
})

// RA-683: only an approved ORS could be updated before registered ones, and
// management-be fills a missing flag as approved, as the summary reads it.
const UPDATE_ORS_OPTIONS = Object.freeze({ approvedWhenUnknown: true })

/**
 * Whether the update is of an approved ORS (on the accreditation) rather than
 * a registered one; with no `selected` flag, approved.
 *
 * @param {object} payload work item payload
 * @returns {boolean}
 */
function isUpdateOfApprovedOrs(payload) {
  return isApprovedOrs(payload, UPDATE_ORS_OPTIONS)
}

/**
 * The request type label: "Update approved ORS" or "Update registered ORS".
 *
 * @param {object} payload work item payload
 * @returns {string}
 */
function describeRequestType(payload) {
  return describeOrsRequestType('Update', payload, UPDATE_ORS_OPTIONS)
}

export const updateOverseasSiteModule = {
  type: updateOverseasSiteType,
  async register(server) {
    registerModuleDetailTemplates(updateOverseasSiteType.id, {
      v1: DETAIL_TEMPLATE_V1,
      // RA-856: v2 adds Query, Continue review and the operator's response.
      // v1 stays as it was, so older items render as they were assessed.
      v2: DETAIL_TEMPLATE_V2,
      // RA-884 (management-be v3) added the non-caller-invocable
      // `duly-make-during-query` and `close-query-for-determination`
      // transitions (`core/standard-workflow.js`). Neither is ever offered
      // as an action, and the queried Duly make / Make determination CTAs are
      // gated by `originStateId` whatever the version, so the page asserts
      // nothing new: it reuses the previous template, as add-ORS v2 did.
      v3: DETAIL_TEMPLATE_V2
    })
    // RA-856: Continue review after a query, as add-ORS has (RA-698).
    server.route([
      ...buildStandardLifecycleRoutes(updateOverseasSiteType.id),
      ...buildOrsContinueReviewRoutes(updateOverseasSiteType.id)
    ])
  }
}
