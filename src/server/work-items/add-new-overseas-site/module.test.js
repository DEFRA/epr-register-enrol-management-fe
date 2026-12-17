import { vi } from 'vitest'

import { assertValidWorkItemModule } from '../core/module.js'
import {
  assertCurrentTemplateVersionIsRegistered,
  clearDetailTemplateRegistry,
  resolveDetailTemplate
} from '../core/templates.js'
import { standardWorkflow } from '../core/standard-workflow.js'
import { requestTypeLabel } from '../core/request-type-label.js'
import { workItemModules } from '../modules.js'
import { addNewOverseasSiteModule, addNewOverseasSiteType } from './module.js'

describe('add-new-overseas-site module (RA-659 / RA-796)', () => {
  afterEach(() => {
    clearDetailTemplateRegistry()
  })

  test('declares the New registered ORS case type configuration', () => {
    expect(addNewOverseasSiteType).toMatchObject({
      id: 'add-new-overseas-site',
      displayName: 'New registered ORS',
      category: 'in-year-change',
      templateVersion: 'v2',
      cardAlwaysShowsSubmittedOn: true
    })
    expect(addNewOverseasSiteType.states).toBe(standardWorkflow.states)
    expect(addNewOverseasSiteType.transitions).toBe(
      standardWorkflow.transitions
    )
  })

  test('is wired into the application', () => {
    expect(workItemModules).toContain(addNewOverseasSiteModule)
  })

  test('belongs to no accreditation', () => {
    expect(addNewOverseasSiteType.hasAccreditation({})).toBe(false)
  })

  // RA-681. One typeId, the label from the site's selected flag.
  test.each([
    [{ site: { selected: false } }, 'New registered ORS'],
    [{ site: {} }, 'New registered ORS'],
    [undefined, 'New registered ORS'],
    [{ site: { selected: true } }, 'New approved ORS']
  ])('labels payload %j "%s"', (payload, label) => {
    expect(requestTypeLabel(addNewOverseasSiteType, payload)).toBe(label)
  })

  test('is a valid module that registers its detail template and its Standard-lifecycle pages', async () => {
    expect(() =>
      assertValidWorkItemModule(addNewOverseasSiteModule)
    ).not.toThrow()
    const server = { route: vi.fn() }

    await addNewOverseasSiteModule.register(server)

    // RA-884: v2 reuses the v1 template.
    for (const version of ['v1', 'v2']) {
      expect(resolveDetailTemplate('add-new-overseas-site', version)).toBe(
        'add-new-overseas-site/detail-v1'
      )
    }
    expect(() =>
      assertCurrentTemplateVersionIsRegistered(
        addNewOverseasSiteType.id,
        addNewOverseasSiteType.templateVersion
      )
    ).not.toThrow()
    const routes = server.route.mock.calls.flatMap(([mounted]) => mounted)
    expect(routes.map((r) => `${r.method} ${r.path}`)).toContain(
      'GET /work-items/add-new-overseas-site/{id}/duly-make'
    )
  })

  // RA-667: only a New approved ORS takes a valid from date.
  test('opts into the Standard lifecycle, with a valid from date for a New approved ORS only', () => {
    const { standardLifecycle } = addNewOverseasSiteType
    expect(
      standardLifecycle.effectiveDate({ payload: { site: { selected: true } } })
    ).toBe(true)
    expect(
      standardLifecycle.effectiveDate({
        payload: { site: { selected: false } }
      })
    ).toBe(false)
    expect(standardLifecycle.effectiveDate(undefined)).toBe(false)
  })

  // RA-667: only a new approved ORS is charged.
  test.each([
    [{ site: { selected: false, chargePence: 0 } }, null],
    [{ site: {} }, null],
    [undefined, null],
    [
      {
        paymentReference: 'PR/PK/EXP/500030',
        site: { selected: true, chargePence: 32800 }
      },
      { chargePence: 32800, paymentReference: 'PR/PK/EXP/500030' }
    ]
  ])('reads payload %j payment details as %j', (payload, details) => {
    expect(
      addNewOverseasSiteType.standardLifecycle.readPaymentDetails({ payload })
    ).toEqual(details)
  })
})
