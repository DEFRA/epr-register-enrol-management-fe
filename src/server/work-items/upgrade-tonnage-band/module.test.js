import { vi } from 'vitest'

import { assertValidWorkItemModule } from '../core/module.js'
import {
  assertCurrentTemplateVersionIsRegistered,
  clearDetailTemplateRegistry,
  resolveDetailTemplate
} from '../core/templates.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { requestTypeLabel } from '../core/request-type-label.js'
import { isOrsQueryType } from '../core/ors-query-type.js'
import { workItemModules } from '../modules.js'
import { upgradeTonnageBandModule, upgradeTonnageBandType } from './module.js'
import { UPGRADE_TONNAGE_BAND_TYPE_ID } from './type-id.js'

describe('upgrade-tonnage-band module (RA-499 / RA-838)', () => {
  afterEach(() => {
    clearDetailTemplateRegistry()
  })

  test('declares the tonnage band upgrade case type configuration', () => {
    expect(UPGRADE_TONNAGE_BAND_TYPE_ID).toBe('upgrade-tonnage-band')
    expect(upgradeTonnageBandType).toMatchObject({
      id: 'upgrade-tonnage-band',
      displayName: 'Upgrade tonnage',
      category: 'in-year-change',
      templateVersion: 'v2',
      cardAlwaysShowsSubmittedOn: true,
      cardAlwaysShowsRequestCount: true,
      cardHidesRegistrationNumber: true
    })
    expect(upgradeTonnageBandType.initialState).toBe(
      standardWorkflow.initialState
    )
    expect(upgradeTonnageBandType.states).toBe(standardWorkflow.states)
    expect(upgradeTonnageBandType.transitions).toBe(
      standardWorkflow.transitions
    )
  })

  test('is wired into the application', () => {
    expect(workItemModules).toContain(upgradeTonnageBandModule)
  })

  test('labels every item "Upgrade tonnage"', () => {
    expect(requestTypeLabel(upgradeTonnageBandType, {})).toBe('Upgrade tonnage')
  })

  test('has the in-year change tabs', () => {
    expect(upgradeTonnageBandType.caseTabs).toEqual([
      'application-summary',
      'accreditation-summary',
      'related-requests',
      'application-history'
    ])
  })

  test('always has an accreditation: only an accredited operator can upgrade', () => {
    expect(upgradeTonnageBandType.hasAccreditation({})).toBe(true)
    expect(upgradeTonnageBandType.hasAccreditation(undefined)).toBe(true)
  })

  test('has no site line on its card', () => {
    expect(upgradeTonnageBandType.describeCardSite).toBeUndefined()
  })

  test('cannot be queried', () => {
    expect(isOrsQueryType(upgradeTonnageBandType.id)).toBe(false)
  })

  test('is a valid module that registers its detail template and its Standard-lifecycle pages', async () => {
    expect(() =>
      assertValidWorkItemModule(upgradeTonnageBandModule)
    ).not.toThrow()
    const server = { route: vi.fn() }

    await upgradeTonnageBandModule.register(server)

    for (const version of ['v1', 'v2']) {
      expect(resolveDetailTemplate('upgrade-tonnage-band', version)).toBe(
        'upgrade-tonnage-band/detail-v1'
      )
    }
    expect(() =>
      assertCurrentTemplateVersionIsRegistered(
        upgradeTonnageBandType.id,
        upgradeTonnageBandType.templateVersion
      )
    ).not.toThrow()
    const routes = server.route.mock.calls.flatMap(([mounted]) => mounted)
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /work-items/upgrade-tonnage-band/{id}/duly-make',
      'POST /work-items/upgrade-tonnage-band/{id}/duly-make',
      'GET /work-items/upgrade-tonnage-band/{id}/decision',
      'POST /work-items/upgrade-tonnage-band/{id}/decision',
      'GET /work-items/upgrade-tonnage-band/{id}/confirm-contact',
      'POST /work-items/upgrade-tonnage-band/{id}/confirm-contact',
      'GET /work-items/upgrade-tonnage-band/{id}/change-valid-from',
      'POST /work-items/upgrade-tonnage-band/{id}/change-valid-from'
    ])
  })

  test('reads the charge from the top of the payload, with the payment reference', () => {
    const { readPaymentDetails } = upgradeTonnageBandType.standardLifecycle
    expect(
      readPaymentDetails({
        payload: { chargePence: 173800, paymentReference: 'PR/PK/REP/500511' }
      })
    ).toEqual({ chargePence: 173800, paymentReference: 'PR/PK/REP/500511' })
    expect(readPaymentDetails(undefined)).toEqual({
      chargePence: undefined,
      paymentReference: undefined
    })
  })

  test('takes no valid from date and uses the request presentation', () => {
    const { standardLifecycle } = upgradeTonnageBandType
    expect(standardLifecycle.effectiveDate).toBe(false)
    expect(standardLifecycle.requestPresentation).toBe(true)
    expect(standardLifecycle.pendingContactBanners).toEqual({
      approved: {
        title: 'Request approved',
        text: 'The request was approved. You now need to contact the applicant about the decision.'
      },
      rejected: {
        title: 'Request refused',
        text: 'The request was refused. You now need to contact the applicant about the decision.'
      }
    })
    expect(standardLifecycle.backend).toBeUndefined()
  })

  test('supplies the "Request granted" confirm-contact banners', () => {
    expect(
      upgradeTonnageBandType.standardLifecycle.contactConfirmedBanners
    ).toEqual({
      approved: {
        title: 'Request granted',
        text: 'The applicant has been contacted and the tonnage band has been updated on their accreditation.'
      },
      rejected: {
        title: 'Request refused',
        text: 'The applicant has been contacted and the tonnage band stays as it was.'
      }
    })
  })
})
