/**
 * RA-813. An ORS withdrawal (`withdraw-overseas-site`) work item is an
 * in-year change: the Applications list renders it with the in-year change
 * card, its detail page has the ORS header and tabs with the ORS and its
 * interim sites read-only, and it follows the Standard lifecycle with a
 * mandatory payment date, "-" for the charge and an effective date on approval.
 *
 * Route-level: the real server and the real module declarations and
 * templates, only the backend API mocked.
 */
import { vi } from 'vitest'
import * as cheerio from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { injectWithCrumb } from '#/test-helpers/csrf.js'

vi.mock(
  '#/server/common/helpers/backend-api/backend-api.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    getWorkItem: vi.fn(),
    getAccreditationSummary: vi.fn(),
    getWorkItems: vi.fn(),
    getRelatedWorkItems: vi.fn(),
    applyWorkItemAction: vi.fn(),
    addWorkItemNote: vi.fn(),
    dulyMakeWorkItem: vi.fn(),
    getDulyMakeDetails: vi.fn(),
    recordWorkItemDecision: vi.fn(),
    confirmWorkItemApplicantContact: vi.fn()
  })
)

const {
  getWorkItem,
  getWorkItems,
  applyWorkItemAction,
  dulyMakeWorkItem,
  getDulyMakeDetails,
  addWorkItemNote,
  recordWorkItemDecision
} = await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '81300001-0000-4000-8000-000000000001'
const DETAIL_URL = `/work-items/${ID}`
const DULY_MAKE_URL = `/work-items/withdraw-overseas-site/${ID}/duly-make`
const DECISION_URL = `/work-items/withdraw-overseas-site/${ID}/decision`
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const NO_VALUE = '-'

const squash = (text) => text.replace(/\s+/g, ' ').trim()

function aSite() {
  return {
    siteId: 902501,
    orsId: '007',
    siteName: 'Denmark PR',
    addressLine1: 'Ejbyvvej 12',
    addressLine2: 'Industrial Park',
    townOrCity: 'Copenhagen',
    country: 'Denmark',
    coordinates: '55.6761, 12.5683',
    contactName: 'John Smith',
    contactEmail: 'john.smith@denmarkpr.com',
    contactPhone: '+23 2489 2862',
    operationCodes: ['R5'],
    chargePence: 0,
    interimSites: [
      {
        siteId: 101,
        siteNumber: 'SN-0101',
        siteName: 'Bharat Recycling',
        country: 'Denmark',
        addressLine1: 'Havnegade 1',
        townOrCity: 'Aarhus',
        contactName: 'Asha Patel',
        operationCodes: ['R13']
      }
    ]
  }
}

function aWithdrawal({ stateId = 'submitted', assignedToName = null } = {}) {
  return {
    id: ID,
    typeId: 'withdraw-overseas-site',
    stateId,
    templateVersion: 'v1',
    submittedAt: '2027-02-11T10:00:00Z',
    lastModifiedAt: '2027-02-11T10:00:00Z',
    assignedToId: assignedToName ? 'test-standard-id' : null,
    assignedToName,
    payload: {
      operatorRequestId: 'request-1:withdraw-overseas-site',
      changeType: 'withdraw-overseas-site',
      organisationName: 'GreenLoop Recovery',
      operatorOrgNumber: 123001,
      material: 'Plastic',
      accreditationYear: 2026,
      applicationReference: 'IYC-ORS-2026-00005',
      submissionReference: 'SUB-2026-0003',
      submissionSize: 1,
      accreditationReference: 'ACC-REP-PL-0007',
      chargePence: 0,
      submittedBy: { fullName: 'Sam Operator' },
      site: aSite()
    },
    availableActions: []
  }
}

let server

describe('RA-813: ORS withdrawal applications', () => {
  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function detailPage(workItem = aWithdrawal()) {
    getWorkItem.mockResolvedValue({ ok: true, workItem })
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: DETAIL_URL
    })
    expect(statusCode).toBe(statusCodes.ok)
    return cheerio.load(result)
  }

  function postForm(url, payload) {
    return injectWithCrumb(server, {
      method: 'POST',
      url,
      payload,
      headers: FORM
    })
  }

  test('the Applications list card shows the request type and the site', async () => {
    getWorkItems.mockResolvedValue({
      ok: true,
      items: [aWithdrawal()],
      totalCount: 1,
      page: 1,
      pageSize: 20
    })

    const { result } = await server.inject({
      method: 'GET',
      url: '/work-items'
    })
    const card = cheerio.load(result)(`[data-work-item-id="${ID}"]`)

    expect(squash(card.find('[data-testid="request-type"]').text())).toBe(
      'Application type: Withdraw approved ORS'
    )
    expect(squash(card.find('[data-testid="application-site"]').text())).toBe(
      'Denmark PR (007)'
    )
  })

  describe('detail page (AC1, AC2)', () => {
    test('has the reference, the location, "-" for the charge and the submission date', async () => {
      const $ = await detailPage()

      expect($('[data-testid="withdraw-overseas-site-detail"]')).toHaveLength(1)
      expect(squash($('[data-testid="case-header-caption"]').text())).toBe(
        'IYC-ORS-2026-00005'
      )
      expect(squash($('[data-testid="case-header-title"]').text())).toBe(
        'Denmark PR (007)'
      )
      const meta = $(
        '[data-testid="case-header-meta"] .app-case-header__meta-item'
      )
        .map((_, el) => squash($(el).text()))
        .get()
      expect(meta).toEqual(
        expect.arrayContaining([
          'Application type: Withdraw approved ORS',
          'Application status: Not started',
          'Assigned to: Unassigned',
          `Due date: ${NO_VALUE}`,
          'Accreditation number: ACC-REP-PL-0007',
          'Location: Ejbyvvej 12, Industrial Park, Copenhagen, Denmark',
          'Material: Plastic',
          'Charge: -',
          'Submitted on: 11 Feb 2027'
        ])
      )
    })

    test('has the four tabs', async () => {
      const $ = await detailPage()

      const tabs = $('[data-testid="case-tabs"] [data-testid^="tab-"]')
        .map((_, el) => $(el).attr('data-testid').replace(/^tab-/, ''))
        .get()
      expect(tabs).toEqual([
        'application-summary',
        'accreditation-summary',
        'related-requests',
        'application-history'
      ])
    })

    test('shows the ORS read-only, with its interim sites under an inset saying approval removes them all', async () => {
      const $ = await detailPage()

      expect(squash($('[data-testid="withdraw-ors-intro"]').text())).toBe(
        'The operator wants to withdraw ORS 007 from their 2026 accreditation.'
      )
      expect(
        squash($('[data-testid="app-detail-value-site-name"]').text())
      ).toBe('Denmark PR')
      expect($('[data-testid="interim-site-name"]').text()).toContain(
        'Bharat Recycling'
      )
      expect(
        squash($('[data-testid="interim-sites-notice"]').text())
      ).toContain(
        'removes the overseas reprocessing site and all of its interim sites'
      )
      expect($('[data-testid="application-effective-date"]')).toHaveLength(0)
    })

    test('shows the effective date once the withdrawal is approved', async () => {
      const item = aWithdrawal({ stateId: 'approved-pending-contact' })
      item.payload.effectiveDate = '2026-12-01'

      const $ = await detailPage(item)

      expect(
        squash($('[data-testid="app-detail-value-effective-date"]').text())
      ).toBe('01 Dec 2026')
    })

    test('offers no Query action (Q1)', async () => {
      const $ = await detailPage(
        aWithdrawal({
          stateId: 'duly-made',
          assignedToName: 'Test Standard User'
        })
      )

      expect($('[data-testid="action-query"]')).toHaveLength(0)
    })

    test('shows the payment date the caseworker recorded', async () => {
      const item = aWithdrawal({ stateId: 'duly-made' })
      item.payload.paymentDate = '2027-02-10T00:00:00Z'

      const $ = await detailPage(item)

      const meta = $(
        '[data-testid="case-header-meta"] .app-case-header__meta-item'
      )
        .map((_, el) => squash($(el).text()))
        .get()
      expect(meta).toContain('Payment date: 10 Feb 2027')
    })
  })

  describe('Duly make (AC4)', () => {
    function dulyMakeDetails() {
      return {
        ok: true,
        details: {
          workItemId: ID,
          chargePence: 0,
          takesPaymentDate: true,
          relatedWorkItems: [
            {
              id: ID,
              typeId: 'withdraw-overseas-site',
              applicationReference: 'IYC-ORS-2026-00005',
              stateId: 'submitted',
              siteName: 'Denmark PR',
              orsId: '007'
            },
            {
              id: '81300001-0000-4000-8000-000000000002',
              typeId: 'update-overseas-site',
              applicationReference: 'IYC-ORS-2026-00006',
              stateId: 'submitted',
              siteName: 'Belgium PR',
              orsId: '010',
              selected: true
            }
          ]
        }
      }
    }

    test('asks for a payment date and shows the charge and payment reference as "-"', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aWithdrawal() })
      getDulyMakeDetails.mockResolvedValue(dulyMakeDetails())

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: DULY_MAKE_URL
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(1)
      expect(
        squash($('[data-testid="duly-making-charge-amount"]').text())
      ).toBe('-')
      expect(
        squash($('[data-testid="duly-making-payment-reference"]').text())
      ).toBe('-')
      expect(
        $('[data-testid="duly-making-related-type"]')
          .map((_, el) => squash($(el).text()))
          .get()
      ).toEqual(['Withdraw approved ORS', 'Update approved ORS'])
    })

    test('sends the payment date entered', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aWithdrawal() })
      getDulyMakeDetails.mockResolvedValue(dulyMakeDetails())
      dulyMakeWorkItem.mockResolvedValue({
        ok: true,
        workItem: aWithdrawal({ stateId: 'duly-made' })
      })
      const today = new Date()

      await postForm(
        DULY_MAKE_URL,
        `payment-date-day=${today.getDate()}&payment-date-month=${today.getMonth() + 1}&payment-date-year=${today.getFullYear()}`
      )

      expect(dulyMakeWorkItem).toHaveBeenCalledTimes(1)
      expect(dulyMakeWorkItem.mock.calls[0][0].paymentDate).toMatch(
        /^\d{4}-\d{2}-\d{2}$/
      )
    })
  })

  describe('determination (AC5, AC7)', () => {
    function anItemIn(stateId) {
      return aWithdrawal({ stateId, assignedToName: 'Test Standard User' })
    }

    test('the Make determination page asks for the effective date', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('duly-made')
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: DECISION_URL
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect(
        $('[data-testid="log-decision-effective-date-group"]')
      ).toHaveLength(1)
    })

    test('approving sends the effective date entered', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })
      addWorkItemNote.mockResolvedValue({ ok: true })
      recordWorkItemDecision.mockResolvedValue({
        ok: true,
        workItem: anItemIn('approved-pending-contact')
      })

      const { statusCode } = await postForm(
        DECISION_URL,
        'decision=approved&decisionNote=Fine&effective-date-day=1&effective-date-month=12&effective-date-year=2026'
      )

      expect(statusCode).toBe(statusCodes.redirect)
      const [args] = recordWorkItemDecision.mock.calls[0]
      expect(args).toMatchObject({
        workItemId: ID,
        outcome: 'approved',
        effectiveDate: '2026-12-01'
      })
      expect(applyWorkItemAction).not.toHaveBeenCalled()
    })
  })
})
