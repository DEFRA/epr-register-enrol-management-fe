import { registerModuleDetailTemplates } from '../core/templates.js'
import { IN_YEAR_CHANGE_CATEGORY } from '../core/categories.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { buildStandardLifecycleRoutes } from '../core/standard-lifecycle/routes.js'
import { CONTACT_CONFIRMED_TITLE } from '../core/standard-lifecycle/lifecycle.js'
import { buildUpgradeTonnageBandSummary } from '#/server/routes/upgrade-tonnage-band/application-summary.js'
import { buildUpgradeTonnageBandHeader } from '#/server/routes/upgrade-tonnage-band/case-header.js'
import {
  ACCREDITATION_SUMMARY_TAB_KEY,
  APPLICATION_HISTORY_TAB_KEY,
  APPLICATION_SUMMARY_TAB_KEY,
  RELATED_REQUESTS_TAB_KEY
} from '#/server/routes/work-items/case-header.js'

import { UPGRADE_TONNAGE_BAND_TYPE_ID } from './type-id.js'

const DETAIL_TEMPLATE_V1 = 'upgrade-tonnage-band/detail-v1'

/**
 * RA-499 / RA-838. Tonnage band upgrade work item module: an operator's
 * request to move an Approved accreditation to a higher tonnage band during
 * the year. Mirrors management-be's `TonnageBandUpgradeType` (RA-497): an
 * in-year change on the Standard workflow, one work item per request (never
 * split per site), charged the band fee difference plus an admin fee.
 *
 * Its card shows the reference numbers an ORS card does, which is none: an
 * ORS card has its site line in place of the registration number and no
 * accreditation number, and there is no site. It always shows its request
 * count, "(1 request)". Its tabs are the ORS types' (Application summary,
 * Accreditation summary, Related change applications, Application history). Its header is the organisation, with
 * the charge and payment date as add-ORS's and no submitted date. Its
 * Application summary compares the band before and after.
 *
 * It opts into the shared Standard lifecycle with management-be's type-less
 * endpoints. Duly make asks for a payment date when the charge (read from the
 * top of the payload, as there is no site) is above 0. No valid from date: the
 * band applies from the approval (management-be sends the effective date).
 * No Query: it is not an ORS query type. Its banners say "Request", as the
 * ORS withdrawal's do.
 */
export const upgradeTonnageBandType = {
  id: UPGRADE_TONNAGE_BAND_TYPE_ID,
  // Kept in step with management-be's `TonnageBandUpgradeType.DisplayName`.
  displayName: 'Upgrade tonnage',
  category: IN_YEAR_CHANGE_CATEGORY,
  // Mirrors management-be's `TonnageBandUpgradeType.TemplateVersion` (v2
  // since RA-884). Keep the two in lock-step: an unregistered version falls
  // back to the generic detail page.
  templateVersion: 'v2',
  initialState: standardWorkflow.initialState,
  states: standardWorkflow.states,
  transitions: standardWorkflow.transitions,
  buildCaseHeader: buildUpgradeTonnageBandHeader,
  caseTabs: [
    APPLICATION_SUMMARY_TAB_KEY,
    ACCREDITATION_SUMMARY_TAB_KEY,
    RELATED_REQUESTS_TAB_KEY,
    APPLICATION_HISTORY_TAB_KEY
  ],
  // Only an Approved accreditation can be upgraded, so there is always one
  // to summarise (management-be reads `accreditationApplicationId`).
  hasAccreditation: () => true,
  buildApplicationSummary: buildUpgradeTonnageBandSummary,
  cardAlwaysShowsSubmittedOn: true,
  // The Figma card shows "(1 request)" for its single-request submission.
  cardAlwaysShowsRequestCount: true,
  // As an ORS card: no registration or accreditation number. There is no
  // site line to stand in its place, so the org line names the operator.
  cardHidesRegistrationNumber: true,
  standardLifecycle: {
    // Both at the top of the payload: there is no site.
    readPaymentDetails: (workItem) => ({
      chargePence: workItem?.payload?.chargePence,
      paymentReference: workItem?.payload?.paymentReference
    }),
    // The band applies from the approval: no valid from date (management-be's
    // `TakesEffectiveDate` false).
    effectiveDate: false,
    // RA-932 section 4: the default "Application approved" / "Application
    // refused" pending-contact banners, as every type's. Once granted,
    // the Application approval section, with no date row (it takes no date).
    approvalSummary: true,
    // RA-932: titled "Applicant contacted", as every type's. RA-948 AC8: the
    // text says what happened to the band.
    contactConfirmedBanners: {
      approved: {
        title: CONTACT_CONFIRMED_TITLE,
        text: 'The applicant has been contacted. The tonnage band has been updated on their accreditation.'
      },
      rejected: {
        title: CONTACT_CONFIRMED_TITLE,
        text: 'The applicant has been contacted. The tonnage band has not been updated on their accreditation.'
      }
    }
  }
}

export const upgradeTonnageBandModule = {
  type: upgradeTonnageBandType,
  async register(server) {
    registerModuleDetailTemplates(upgradeTonnageBandType.id, {
      v1: DETAIL_TEMPLATE_V1,
      // RA-884 (management-be v2) added the non-caller-invocable
      // `duly-make-during-query` and `close-query-for-determination`
      // transitions (`core/standard-workflow.js`). It has no generic actions,
      // so no Query, and is never queried: neither is reachable, and the page
      // asserts nothing new. It reuses the previous template.
      v2: DETAIL_TEMPLATE_V1
    })
    server.route(buildStandardLifecycleRoutes(upgradeTonnageBandType.id))
  }
}
