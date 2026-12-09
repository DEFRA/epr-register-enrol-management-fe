import { vi } from 'vitest'

import { assertValidWorkItemModule } from '../core/module.js'
import {
  assertCurrentTemplateVersionIsRegistered,
  clearDetailTemplateRegistry,
  resolveDetailTemplate
} from '../core/templates.js'
import {
  clearWorkItemRegistry,
  registerWorkItemType
} from '../core/registry.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import {
  effectiveDateLabel,
  takesPaymentDate
} from '../core/standard-lifecycle/lifecycle.js'
import { buildPaymentDetails } from '../core/standard-lifecycle/duly-making/controller.js'
import { workItemModules } from '../modules.js'
import {
  withdrawOverseasSiteModule,
  withdrawOverseasSiteType
} from './module.js'

describe('withdraw-overseas-site module (RA-813)', () => {
  afterEach(() => {
    clearWorkItemRegistry()
    clearDetailTemplateRegistry()
  })

  test('declares the ORS withdrawal case type configuration', () => {
    expect(withdrawOverseasSiteType).toMatchObject({
      id: 'withdraw-overseas-site',
      displayName: 'Withdraw approved ORS',
      category: 'in-year-change',
      templateVersion: 'v1',
      cardAlwaysShowsSubmittedOn: true
    })
    expect(withdrawOverseasSiteType.initialState).toBe(
      standardWorkflow.initialState
    )
    expect(withdrawOverseasSiteType.states).toBe(standardWorkflow.states)
    expect(withdrawOverseasSiteType.transitions).toBe(
      standardWorkflow.transitions
    )
  })

  test('is wired into the application', () => {
    expect(workItemModules).toContain(withdrawOverseasSiteModule)
  })

  test('has the AC1 tabs', () => {
    expect(withdrawOverseasSiteType.caseTabs).toEqual([
      'application-summary',
      'accreditation-summary',
      'related-requests',
      'application-history'
    ])
  })

  test('always has an accreditation', () => {
    expect(withdrawOverseasSiteType.hasAccreditation(undefined)).toBe(true)
  })

  test('describes the card site as the site name and its ORS id', () => {
    expect(
      withdrawOverseasSiteType.describeCardSite({
        site: { siteName: 'Denmark PR', orsId: '007' }
      })
    ).toEqual({ name: 'Denmark PR', reference: '007' })
  })

  test('is a valid module that registers its template and Standard-lifecycle pages, with no Query', async () => {
    expect(() =>
      assertValidWorkItemModule(withdrawOverseasSiteModule)
    ).not.toThrow()
    const server = { route: vi.fn() }

    await withdrawOverseasSiteModule.register(server)

    expect(resolveDetailTemplate('withdraw-overseas-site', 'v1')).toBe(
      'withdraw-overseas-site/detail-v1'
    )
    expect(() =>
      assertCurrentTemplateVersionIsRegistered(
        withdrawOverseasSiteType.id,
        withdrawOverseasSiteType.templateVersion
      )
    ).not.toThrow()
    const routes = server.route.mock.calls.flatMap(([mounted]) => mounted)
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /work-items/withdraw-overseas-site/{id}/duly-make',
      'POST /work-items/withdraw-overseas-site/{id}/duly-make',
      'GET /work-items/withdraw-overseas-site/{id}/decision',
      'POST /work-items/withdraw-overseas-site/{id}/decision',
      'GET /work-items/withdraw-overseas-site/{id}/confirm-contact',
      'POST /work-items/withdraw-overseas-site/{id}/confirm-contact',
      'GET /work-items/withdraw-overseas-site/{id}/change-valid-from',
      'POST /work-items/withdraw-overseas-site/{id}/change-valid-from'
    ])
  })

  // AC4 / Q2 / Q6: related list, no payment date, effective date.
  test('opts into the Standard lifecycle with no payment date and an effective date', () => {
    const { standardLifecycle } = withdrawOverseasSiteType
    expect(standardLifecycle.relatedWorkItems).toBe(true)
    expect(standardLifecycle.effectiveDate).toBe(true)
    expect(standardLifecycle.paymentDate).toBeUndefined()
    expect(standardLifecycle.readPaymentDetails).toBeUndefined()
    expect(standardLifecycle.backend).toBeUndefined()
  })

  // AC4: with no payment details to read, no payment date is taken.
  test('takes no payment date when management-be cannot say', () => {
    registerWorkItemType(withdrawOverseasSiteType)

    expect(takesPaymentDate('withdraw-overseas-site')).toBe(false)
  })

  // AC4a: the charge and payment reference read "-", as no payment date is taken.
  test('shows the charge and payment reference as "-" on Duly make', () => {
    registerWorkItemType(withdrawOverseasSiteType)

    expect(
      buildPaymentDetails(
        {
          payload: { site: { chargePence: 0 }, paymentReference: 'IYC-ORS-1' }
        },
        'withdraw-overseas-site',
        false
      )
    ).toEqual({ chargeAmount: '-', paymentReference: '-' })
  })

  // AC4a: the page that re-renders when the work item can't be re-read passes
  // an empty item through the same rules, so it still shows "-".
  test('shows "-" for an item that cannot be read', () => {
    registerWorkItemType(withdrawOverseasSiteType)

    expect(buildPaymentDetails({}, 'withdraw-overseas-site', false)).toEqual({
      chargeAmount: '-',
      paymentReference: '-'
    })
  })

  test('names the date "Valid to date" in every place (RA-812)', () => {
    registerWorkItemType(withdrawOverseasSiteType)

    expect(effectiveDateLabel('withdraw-overseas-site')).toBe('Valid to date')
    expect(effectiveDateLabel('add-overseas-site')).toBe('Valid from date')
    expect(effectiveDateLabel(undefined)).toBe('Valid from date')
  })

  test('supplies its own confirm-contact success banners', () => {
    const banners =
      withdrawOverseasSiteType.standardLifecycle.contactConfirmedBanners
    expect(banners.approved.title).toBe('Applicant contacted')
    // RA-812: the RA-795 design's copy.
    expect(banners.approved.text).toBe(
      'The applicant has been contacted and the change granted.'
    )
    expect(banners.rejected.text).toContain('stays on their accreditation')
  })
})
