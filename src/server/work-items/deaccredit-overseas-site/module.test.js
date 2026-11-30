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
import { buildPaymentDetails } from '../core/standard-lifecycle/duly-making/controller.js'
import { workItemModules } from '../modules.js'
import {
  deaccreditOverseasSiteModule,
  deaccreditOverseasSiteType
} from './module.js'

describe('deaccredit-overseas-site module (RA-813)', () => {
  afterEach(() => {
    clearWorkItemRegistry()
    clearDetailTemplateRegistry()
  })

  test('declares the ORS withdrawal case type configuration', () => {
    expect(deaccreditOverseasSiteType).toMatchObject({
      id: 'deaccredit-overseas-site',
      displayName: 'ORS withdrawal',
      category: 'in-year-change',
      templateVersion: 'v1',
      cardAlwaysShowsSubmittedOn: true
    })
    expect(deaccreditOverseasSiteType.initialState).toBe(
      standardWorkflow.initialState
    )
    expect(deaccreditOverseasSiteType.states).toBe(standardWorkflow.states)
    expect(deaccreditOverseasSiteType.transitions).toBe(
      standardWorkflow.transitions
    )
  })

  test('is wired into the application', () => {
    expect(workItemModules).toContain(deaccreditOverseasSiteModule)
  })

  test('has the AC1 tabs', () => {
    expect(deaccreditOverseasSiteType.caseTabs).toEqual([
      'application-summary',
      'accreditation-summary',
      'related-requests',
      'application-history'
    ])
  })

  test('always has an accreditation', () => {
    expect(deaccreditOverseasSiteType.hasAccreditation(undefined)).toBe(true)
  })

  test('describes the card site as the site name and its ORS id', () => {
    expect(
      deaccreditOverseasSiteType.describeCardSite({
        site: { siteName: 'Denmark PR', orsId: '007' }
      })
    ).toEqual({ name: 'Denmark PR', reference: '007' })
  })

  test('is a valid module that registers its template and Standard-lifecycle pages, with no Query', async () => {
    expect(() =>
      assertValidWorkItemModule(deaccreditOverseasSiteModule)
    ).not.toThrow()
    const server = { route: vi.fn() }

    await deaccreditOverseasSiteModule.register(server)

    expect(resolveDetailTemplate('deaccredit-overseas-site', 'v1')).toBe(
      'deaccredit-overseas-site/detail-v1'
    )
    expect(() =>
      assertCurrentTemplateVersionIsRegistered(
        deaccreditOverseasSiteType.id,
        deaccreditOverseasSiteType.templateVersion
      )
    ).not.toThrow()
    const routes = server.route.mock.calls.flatMap(([mounted]) => mounted)
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /work-items/deaccredit-overseas-site/{id}/duly-make',
      'POST /work-items/deaccredit-overseas-site/{id}/duly-make',
      'GET /work-items/deaccredit-overseas-site/{id}/decision',
      'POST /work-items/deaccredit-overseas-site/{id}/decision',
      'GET /work-items/deaccredit-overseas-site/{id}/confirm-contact',
      'POST /work-items/deaccredit-overseas-site/{id}/confirm-contact',
      'GET /work-items/deaccredit-overseas-site/{id}/change-valid-from',
      'POST /work-items/deaccredit-overseas-site/{id}/change-valid-from'
    ])
  })

  // AC4 / Q2 / Q3 / Q6: related list, mandatory payment date, effective date.
  test('opts into the Standard lifecycle with a payment date and an effective date', () => {
    const { standardLifecycle } = deaccreditOverseasSiteType
    expect(standardLifecycle.relatedWorkItems).toBe(true)
    expect(standardLifecycle.effectiveDate).toBe(true)
    expect(standardLifecycle.paymentDate).toBeUndefined()
    expect(standardLifecycle.backend).toBeUndefined()
  })

  // AC4a: the charge and payment reference read "-", while a payment date is taken.
  test('shows the charge and payment reference as "-" on Duly make', () => {
    registerWorkItemType(deaccreditOverseasSiteType)

    expect(
      buildPaymentDetails(
        {
          payload: { site: { chargePence: 0 }, paymentReference: 'IYC-ORS-1' }
        },
        'deaccredit-overseas-site',
        true
      )
    ).toEqual({ chargeAmount: '-', paymentReference: '-' })
  })

  test('supplies its own confirm-contact success banners', () => {
    const banners =
      deaccreditOverseasSiteType.standardLifecycle.contactConfirmedBanners
    expect(banners.approved.title).toBe('Applicant contacted')
    expect(banners.approved.text).toContain('withdrawn')
    expect(banners.rejected.text).toContain('stays on their accreditation')
  })
})
