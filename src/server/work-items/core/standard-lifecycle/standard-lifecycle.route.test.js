/**
 * RA-495. The shared Standard-workflow lifecycle pages (Duly make, Make
 * determination, Confirm applicant contact), the detail-page CTAs and the
 * pending-contact banner, used by a case type other than re-accreditation.
 *
 * Route-level: the real server, the real modules plus one test-only module
 * that opts into the Standard lifecycle, only the backend API mocked. The
 * test type supplies its own payment details and takes the default
 * (type-less) management-be lifecycle endpoints.
 */
import { vi } from 'vitest'
import * as cheerio from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { TEST_STANDARD_USER } from '#/server/common/helpers/auth/stub-auth-plugin.js'
import { injectWithCrumb } from '#/test-helpers/csrf.js'

const TEST_TYPE_ID = 'test-standard-lifecycle'

vi.mock('#/server/work-items/modules.js', async (importOriginal) => {
  const actual = await importOriginal()
  const { standardWorkflow } =
    await import('#/server/work-items/core/standard-workflow.js')
  const { registerModuleDetailTemplates } =
    await import('#/server/work-items/core/templates.js')
  const { buildStandardLifecycleRoutes, STANDARD_LIFECYCLE_DETAIL_TEMPLATE } =
    await import('#/server/work-items/core/standard-lifecycle/routes.js')

  const type = {
    id: 'test-standard-lifecycle',
    displayName: 'Test Standard type',
    templateVersion: 'v1',
    initialState: standardWorkflow.initialState,
    states: standardWorkflow.states,
    transitions: standardWorkflow.transitions,
    standardLifecycle: {
      readPaymentDetails: (workItem) => ({
        chargePence: workItem.payload?.siteChargePence,
        paymentReference: workItem.payload?.operatorPaymentReference
      })
    }
  }
  const testModule = {
    type,
    async register(server) {
      registerModuleDetailTemplates(type.id, {
        v1: STANDARD_LIFECYCLE_DETAIL_TEMPLATE
      })
      server.route(buildStandardLifecycleRoutes(type.id))
    }
  }
  return { workItemModules: [...actual.workItemModules, testModule] }
})

vi.mock('#/server/common/helpers/backend-api/backend-api.js', () => ({
  getReAccreditationPriorYear: vi.fn(),
  getBackendHealth: vi.fn(),
  getWorkItem: vi.fn(),
  getWorkItems: vi.fn(),
  assignWorkItem: vi.fn(),
  unassignWorkItem: vi.fn(),
  applyWorkItemAction: vi.fn(),
  addWorkItemNote: vi.fn(),
  dulyMakeWorkItem: vi.fn(),
  getDulyMakeDetails: vi.fn(),
  recordWorkItemDecision: vi.fn(),
  confirmWorkItemApplicantContact: vi.fn(),
  extendWorkItemSla: vi.fn(),
  raiseWorkItemQuery: vi.fn(),
  updateRecyclingOperations: vi.fn(),
  createWorkItem: vi.fn()
}))

const {
  getWorkItem,
  addWorkItemNote,
  applyWorkItemAction,
  dulyMakeWorkItem,
  getDulyMakeDetails,
  recordWorkItemDecision,
  confirmWorkItemApplicantContact
} = await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '49500002-0000-4000-8000-000000000495'
const REF = 'TST-2026-00495'
const DETAIL_URL = `/work-items/${ID}`
const DULY_MAKE_URL = `/work-items/${TEST_TYPE_ID}/${ID}/duly-make`
const DECISION_URL = `/work-items/${TEST_TYPE_ID}/${ID}/decision`
const CONFIRM_URL = `/work-items/${TEST_TYPE_ID}/${ID}/confirm-contact`

function aWorkItem(overrides = {}) {
  const { payload, ...rest } = overrides
  const stateId = rest.stateId ?? 'submitted'
  return {
    id: ID,
    typeId: TEST_TYPE_ID,
    templateVersion: 'v1',
    stateId,
    originStateId: stateId,
    applicationReference: REF,
    submittedAt: '2026-09-01T10:00:00Z',
    lastModifiedAt: '2026-10-20T10:00:00Z',
    assignedToId: TEST_STANDARD_USER.id,
    assignedToName: TEST_STANDARD_USER.name,
    availableActions: [],
    auditLog: [],
    payload: {
      applicationReference: REF,
      siteChargePence: 98400,
      operatorPaymentReference: 'PR/PK/REP/123001',
      ...payload
    },
    ...rest
  }
}

function okWorkItem(overrides) {
  return { ok: true, workItem: aWorkItem(overrides) }
}

function squash(text) {
  return text.replace(/\s+/g, ' ').trim()
}

function postForm(url, payload) {
  return injectWithCrumb(server, {
    method: 'POST',
    url,
    payload,
    headers: { 'content-type': 'application/x-www-form-urlencoded' }
  })
}

let server

beforeAll(async () => {
  server = await createServer()
  await server.initialize()
})

afterAll(async () => {
  await server.stop({ timeout: 0 })
})

beforeEach(() => {
  vi.clearAllMocks()
  getWorkItem.mockResolvedValue(okWorkItem())
  getDulyMakeDetails.mockResolvedValue({
    ok: true,
    details: { workItemId: ID, takesPaymentDate: true }
  })
})

describe('RA-495: Duly make for a non-re-accreditation Standard type', () => {
  test('GET renders the form with the payment details the type supplies', async () => {
    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_URL
    })

    expect(statusCode).toBe(statusCodes.ok)
    const $ = cheerio.load(result)
    expect(squash($('h1').text())).toBe('Duly make the application')
    expect(squash($('[data-testid="duly-making-charge-amount"]').text())).toBe(
      '£984.00'
    )
    expect(
      squash($('[data-testid="duly-making-payment-reference"]').text())
    ).toBe('PR/PK/REP/123001')
    expect($('[data-testid="duly-making-form"]').attr('action')).toBe(
      DULY_MAKE_URL
    )
    expect($('[data-testid="duly-making-cancel"]').attr('href')).toBe(
      DETAIL_URL
    )
  })

  // RA-884 AC10. Queried before it was duly made: the normal Duly make
  // page, and the query stays open (management-be keeps it queried).
  test('GET renders the form for a queried work item that is not yet duly made', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'queried', originStateId: 'submitted' })
    )

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_URL
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(
      cheerio.load(result)('[data-testid="duly-making-form"]').attr('action')
    ).toBe(DULY_MAKE_URL)
  })

  test('GET redirects a queried work item that is already duly made', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'queried', originStateId: 'duly-made' })
    )

    const response = await server.inject({ method: 'GET', url: DULY_MAKE_URL })

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
  })

  test('POST duly makes through the type-less endpoint and returns to the detail page', async () => {
    dulyMakeWorkItem.mockResolvedValue(okWorkItem({ stateId: 'duly-made' }))

    const response = await postForm(
      DULY_MAKE_URL,
      'payment-date-day=1&payment-date-month=10&payment-date-year=2026'
    )

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
    expect(dulyMakeWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, paymentDate: '2026-10-01' })
    )
    expect(dulyMakeWorkItem.mock.calls[0][0]).not.toHaveProperty('typeSegment')
  })

  test('POST re-renders a payment-date error in place without calling the backend', async () => {
    const response = await postForm(DULY_MAKE_URL, 'payment-date-day=')

    expect(response.statusCode).toBe(statusCodes.badRequest)
    const $ = cheerio.load(response.result)
    expect($('[data-testid="duly-making-error-summary"]').length).toBe(1)
    expect($('[data-testid="duly-making-form"]').attr('action')).toBe(
      DULY_MAKE_URL
    )
    expect(
      squash($('[data-testid="duly-making-payment-reference"]').text())
    ).toBe('PR/PK/REP/123001')
    expect(dulyMakeWorkItem).not.toHaveBeenCalled()
  })
})

// RA-659. Whether Duly make asks for a payment date follows management-be's
// `takesPaymentDate` (from the work item's charge) for every type, not a
// per-type flag.
describe('RA-659: Duly make follows the charge for every Standard type', () => {
  function details(takesPaymentDate, chargePence) {
    return {
      ok: true,
      details: {
        workItemId: ID,
        chargePence,
        takesPaymentDate
      }
    }
  }

  test('GET asks for no payment date and shows "-" for a work item with no charge', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ payload: { siteChargePence: 0 } })
    )
    getDulyMakeDetails.mockResolvedValue(details(false, 0))

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_URL
    })

    expect(statusCode).toBe(statusCodes.ok)
    const $ = cheerio.load(result)
    expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(0)
    expect(squash($('[data-testid="duly-making-charge-amount"]').text())).toBe(
      '-'
    )
    expect(
      squash($('[data-testid="duly-making-payment-reference"]').text())
    ).toBe('-')
  })

  test('GET asks for the payment date for a charged work item', async () => {
    getDulyMakeDetails.mockResolvedValue(details(true, 98400))

    const { result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_URL
    })

    const $ = cheerio.load(result)
    expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(1)
    expect(squash($('[data-testid="duly-making-charge-amount"]').text())).toBe(
      '£984.00'
    )
  })

  test('POST duly makes a work item with no charge with no payment date', async () => {
    getDulyMakeDetails.mockResolvedValue(details(false, 0))
    dulyMakeWorkItem.mockResolvedValue(okWorkItem({ stateId: 'duly-made' }))

    const response = await postForm(DULY_MAKE_URL, '')

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
    expect(dulyMakeWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, paymentDate: null })
    )
  })

  test('POST refuses a charged work item with no payment date without calling the backend', async () => {
    getDulyMakeDetails.mockResolvedValue(details(true, 98400))

    const response = await postForm(DULY_MAKE_URL, '')

    expect(response.statusCode).toBe(statusCodes.badRequest)
    expect(dulyMakeWorkItem).not.toHaveBeenCalled()
  })

  // RA-893: nothing is guessed from the type.
  test('GET shows an error page, not the form, when management-be cannot say', async () => {
    getDulyMakeDetails.mockResolvedValue({ ok: false, status: 500 })

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_URL
    })

    expect(statusCode).toBe(statusCodes.badGateway)
    const $ = cheerio.load(result)
    expect($('[data-testid="duly-making-form"]')).toHaveLength(0)
    expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(0)
  })
})

describe('RA-495: the type scopes its own pages', () => {
  test.each([DULY_MAKE_URL, DECISION_URL, CONFIRM_URL])(
    'GET %s redirects a work item of another type to its detail page',
    async (url) => {
      getWorkItem.mockResolvedValue(
        okWorkItem({ typeId: 're-accreditation', stateId: 'submitted' })
      )

      const response = await server.inject({ method: 'GET', url })

      expect(response.statusCode).toBe(statusCodes.redirect)
      expect(response.headers.location).toBe(DETAIL_URL)
    }
  )

  test('a re-accreditation page redirects a work item of the test type', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `/work-items/re-accreditation/${ID}/duly-make`
    })

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
  })

  test('a type that has not mounted the lifecycle pages has none', async () => {
    const response = await server.inject({
      method: 'GET',
      url: `/work-items/not-a-standard-type/${ID}/duly-make`
    })

    expect(response.statusCode).toBe(statusCodes.notFound)
  })
})

describe('RA-495: Make determination for a non-re-accreditation Standard type', () => {
  test('GET renders the radio page for a decidable work item', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'assessment-in-progress' })
    )

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DECISION_URL
    })

    expect(statusCode).toBe(statusCodes.ok)
    const $ = cheerio.load(result)
    expect(squash($('h1').text())).toBe('Make determination')
    expect($('[data-testid="log-decision-form"]').attr('action')).toBe(
      DECISION_URL
    )
    expect($('[data-testid="decision-approved"]').length).toBe(1)
    expect($('[data-testid="decision-refused"]').length).toBe(1)
  })

  // RA-884 AC01/AC04. The "Important" banner, directly under the page title,
  // with the existing "final" warning kept under it.
  const OPEN_QUERY_BANNER = '[data-testid="log-decision-open-query-banner"]'
  const OPEN_QUERY_TEXT =
    'There is an open query on this application. If you make a determination, the query will be closed and the operator will no longer be able to respond.'

  function expectOpenQueryBannerUnderTitle($) {
    const banner = $(OPEN_QUERY_BANNER)
    expect(banner.length).toBe(1)
    expect(
      squash(banner.find('.govuk-notification-banner__title').text())
    ).toBe('Important')
    expect(
      squash(banner.find('.govuk-notification-banner__content').text())
    ).toBe(OPEN_QUERY_TEXT)
    // GOV.UK blue, not the service's Defra-green brand colour: green is
    // reserved for success banners.
    expect(banner.hasClass('app-notification-banner--info')).toBe(true)
    expect(banner.hasClass('govuk-notification-banner--success')).toBe(false)
    expect(banner.hasClass('app-notification-banner--error')).toBe(false)
    // Directly under the h1: the first thing on the page after the heading.
    const firstUnderHeading = $('[data-testid="app-heading"]')
      .next()
      .find('.govuk-grid-column-two-thirds')
      .children()
      .first()
    expect(firstUnderHeading.attr('data-testid')).toBe(
      'log-decision-open-query-banner'
    )
    // The final-determination warning stays, under the banner.
    expect(banner.nextAll('[data-testid="log-decision-warning"]').length).toBe(
      1
    )
  }

  test('GET shows the open-query banner for a queried, duly made work item', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'queried', originStateId: 'duly-made' })
    )

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DECISION_URL
    })

    expect(statusCode).toBe(statusCodes.ok)
    expectOpenQueryBannerUnderTitle(cheerio.load(result))
  })

  test('GET shows no open-query banner without an open query', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'assessment-in-progress' })
    )

    const { result } = await server.inject({ method: 'GET', url: DECISION_URL })

    const $ = cheerio.load(result)
    expect($(OPEN_QUERY_BANNER).length).toBe(0)
    expect($('[data-testid="log-decision-warning"]').length).toBe(1)
  })

  test('POST keeps the open-query banner when it re-renders with errors', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'queried', originStateId: 'awaiting-decision' })
    )

    const response = await postForm(DECISION_URL, 'decisionNote=x')

    expect(response.statusCode).toBe(statusCodes.badRequest)
    const $ = cheerio.load(response.result)
    expect($('[data-testid="log-decision-error-summary"]').length).toBe(1)
    expectOpenQueryBannerUnderTitle($)
    expect(recordWorkItemDecision).not.toHaveBeenCalled()
  })

  // RA-884 AC01. management-be closes the query in the same call; the
  // frontend starts nothing first.
  test('POST records the decision for a queried, duly made work item', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'queried', originStateId: 'duly-made' })
    )
    recordWorkItemDecision.mockResolvedValue(
      okWorkItem({ stateId: 'approved-pending-contact' })
    )

    const response = await postForm(DECISION_URL, 'decision=approved')

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
    expect(applyWorkItemAction).not.toHaveBeenCalled()
    expect(recordWorkItemDecision).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, outcome: 'approved' })
    )
  })

  // RA-884 AC07. The operator replied while the page was open.
  test('POST records the decision for a work item the operator has since answered (updated)', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({
        stateId: 'updated',
        originStateId: 'assessment-in-progress'
      })
    )
    recordWorkItemDecision.mockResolvedValue(
      okWorkItem({ stateId: 'rejected-pending-contact' })
    )

    const response = await postForm(DECISION_URL, 'decision=rejected')

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
    expect(recordWorkItemDecision).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, outcome: 'rejected' })
    )
  })

  test('GET redirects a queried work item that is not yet duly made', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'queried', originStateId: 'submitted' })
    )

    const response = await server.inject({ method: 'GET', url: DECISION_URL })

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
  })

  test('GET redirects a work item that is not yet duly made', async () => {
    const response = await server.inject({ method: 'GET', url: DECISION_URL })

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
  })

  test('POST records the note and the decision through the type-less endpoint', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'assessment-in-progress' })
    )
    addWorkItemNote.mockResolvedValue({ ok: true })
    recordWorkItemDecision.mockResolvedValue(
      okWorkItem({ stateId: 'rejected-pending-contact' })
    )

    const response = await postForm(
      DECISION_URL,
      'decision=rejected&decisionNote=Site%20not%20eligible'
    )

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
    expect(addWorkItemNote).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, text: 'Site not eligible' })
    )
    expect(recordWorkItemDecision).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, outcome: 'rejected' })
    )
    expect(recordWorkItemDecision.mock.calls[0][0]).not.toHaveProperty(
      'typeSegment'
    )
  })

  test('POST starts assessment first for a Duly made work item', async () => {
    getWorkItem.mockResolvedValue(okWorkItem({ stateId: 'duly-made' }))
    applyWorkItemAction.mockResolvedValue(
      okWorkItem({ stateId: 'assessment-started' })
    )
    recordWorkItemDecision.mockResolvedValue(
      okWorkItem({ stateId: 'approved-pending-contact' })
    )

    const response = await postForm(DECISION_URL, 'decision=approved')

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(applyWorkItemAction).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, actionId: 'start-assessment' })
    )
    expect(recordWorkItemDecision).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID, outcome: 'approved' })
    )
  })
})

describe('RA-495: the detail page of a non-re-accreditation Standard type', () => {
  async function renderDetail(overrides) {
    getWorkItem.mockResolvedValue(okWorkItem(overrides))
    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DETAIL_URL
    })
    expect(statusCode).toBe(statusCodes.ok)
    return cheerio.load(result)
  }

  test('a Not started item offers Duly make, linking to the type’s page', async () => {
    const $ = await renderDetail({ stateId: 'submitted' })

    const cta = $('[data-testid="duly-make-cta"]')
    expect(squash(cta.text())).toBe('Duly make')
    expect(cta.attr('href')).toBe(DULY_MAKE_URL)
    expect($('[data-testid="log-decision-cta"]').length).toBe(0)
    // Query stays re-accreditation-only.
    expect($('[data-testid="action-query"]').length).toBe(0)
  })

  test('a Duly made item offers Make Determination, linking to the type’s page', async () => {
    const $ = await renderDetail({ stateId: 'duly-made' })

    const cta = $('[data-testid="log-decision-cta"]')
    expect(squash(cta.text())).toBe('Make Determination')
    expect(cta.attr('href')).toBe(DECISION_URL)
    expect($('[data-testid="duly-make-cta"]').length).toBe(0)
  })

  // RA-884: Duly make, not Make Determination, is offered whilst queried
  // before it is duly made.
  test('a queried item that is not yet duly made offers Duly make only', async () => {
    const $ = await renderDetail({
      stateId: 'queried',
      originStateId: 'submitted'
    })

    expect($('[data-testid="duly-make-cta"]').attr('href')).toBe(DULY_MAKE_URL)
    expect($('[data-testid="log-decision-cta"]').length).toBe(0)
  })

  // RA-884: Make Determination is offered whilst queried once duly made.
  test.each(['duly-made', 'assessment-in-progress', 'awaiting-decision'])(
    'a queried item with origin %s offers Make Determination only',
    async (originStateId) => {
      const $ = await renderDetail({ stateId: 'queried', originStateId })

      expect($('[data-testid="log-decision-cta"]').attr('href')).toBe(
        DECISION_URL
      )
      expect($('[data-testid="duly-make-cta"]').length).toBe(0)
    }
  )

  // RA-884: after the operator replies, the detail page keeps offering
  // Continue review alone, although the decision ROUTE accepts an `updated`
  // item (the reply race, AC07).
  test.each(['assessment-in-progress', 'awaiting-decision'])(
    'an updated item with origin %s does not offer Make Determination',
    async (originStateId) => {
      const $ = await renderDetail({ stateId: 'updated', originStateId })

      expect($('[data-testid="log-decision-cta"]').length).toBe(0)
      expect($('[data-testid="duly-make-cta"]').length).toBe(0)
    }
  )

  test('a determination pending contact shows the banner and only Confirm applicant contact', async () => {
    const $ = await renderDetail({
      stateId: 'approved-pending-contact',
      availableActions: [
        {
          actionId: 'sla-extend',
          displayName: 'Extend SLA',
          fromStateId: 'approved-pending-contact',
          toStateId: 'approved-pending-contact',
          callerInvocable: true
        }
      ]
    })

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    expect(squash(banner.text())).toContain('Application approved')
    expect(squash(banner.text())).toContain(
      "Contact the applicant to tell them that their application has been approved and then confirm that you've contacted them."
    )
    const cta = $('[data-testid="confirm-applicant-contact-cta"]')
    expect(cta.attr('href')).toBe(CONFIRM_URL)
    expect(
      banner
        .find('[data-testid="standard-lifecycle-pending-contact-link"]')
        .attr('href')
    ).toBe(CONFIRM_URL)
    expect($('[data-testid="log-decision-cta"]').length).toBe(0)
    expect($('[data-testid="action-sla-extend"]').length).toBe(0)
  })

  test('a refusal pending contact shows the refused banner', async () => {
    const $ = await renderDetail({ stateId: 'rejected-pending-contact' })

    expect(
      squash(
        $('[data-testid="standard-lifecycle-pending-contact-banner"]').text()
      )
    ).toContain('Application refused')
    expect(
      $('[data-testid="standard-lifecycle-pending-contact-accreditation-id"]')
        .length
    ).toBe(0)
  })

  test.each([
    ['approved', 'Granted', 'govuk-tag--green'],
    ['rejected', 'Refused', 'govuk-tag--red']
  ])(
    'a closed %s item shows the Standard-workflow outcome tag and no actions',
    async (stateId, label, tagClass) => {
      const $ = await renderDetail({ stateId })

      expect(
        $('[data-testid="standard-lifecycle-readonly-actions"]').length
      ).toBe(1)
      const tag = $('[data-testid="standard-lifecycle-state-tag"]')
      expect(squash(tag.text())).toBe(label)
      expect(tag.hasClass(tagClass)).toBe(true)
      expect($('[data-testid="confirm-applicant-contact-cta"]').length).toBe(0)
      expect($('[data-testid="assignment-closed"]').length).toBe(1)
    }
  )
})

describe('RA-495: Confirm applicant contact for a non-re-accreditation Standard type', () => {
  test('GET renders the confirm page for a work item pending contact', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'approved-pending-contact' })
    )

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: CONFIRM_URL
    })

    expect(statusCode).toBe(statusCodes.ok)
    const $ = cheerio.load(result)
    expect(squash($('h1').text())).toBe('Confirm applicant contact')
    expect($('[data-testid="confirm-contact-form"]').attr('action')).toBe(
      CONFIRM_URL
    )
  })

  test('GET redirects a work item that is not pending contact', async () => {
    const response = await server.inject({ method: 'GET', url: CONFIRM_URL })

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
  })

  test('POST applies the determination through the type-less endpoint', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'rejected-pending-contact' })
    )
    confirmWorkItemApplicantContact.mockResolvedValue(
      okWorkItem({ stateId: 'rejected' })
    )

    const response = await postForm(CONFIRM_URL, 'applicantContacted=yes')

    expect(response.statusCode).toBe(statusCodes.redirect)
    expect(response.headers.location).toBe(DETAIL_URL)
    expect(confirmWorkItemApplicantContact).toHaveBeenCalledWith(
      expect.objectContaining({ workItemId: ID })
    )
    expect(confirmWorkItemApplicantContact.mock.calls[0][0]).not.toHaveProperty(
      'typeSegment'
    )
  })

  test('POST re-renders with a retryable failure banner when the backend fails', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ stateId: 'approved-pending-contact' })
    )
    confirmWorkItemApplicantContact.mockResolvedValue({
      ok: false,
      reason: 'server',
      status: 500
    })

    const response = await postForm(CONFIRM_URL, 'applicantContacted=yes')

    expect(response.statusCode).toBe(statusCodes.badGateway)
    const $ = cheerio.load(response.result)
    expect(
      squash($('[data-testid="confirm-contact-failure-banner"]').text())
    ).toContain('Nothing has been changed. Try again.')
  })
})
