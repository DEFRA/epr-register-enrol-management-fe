/**
 * RA-813. An ORS withdrawal (`withdraw-overseas-site`) work item is an
 * in-year change: the Applications list renders it with the in-year change
 * card, its detail page has the ORS header and tabs with the ORS and its
 * interim sites read-only, and it follows the Standard lifecycle with no
 * payment date, "-" for the charge and an effective date on approval.
 *
 * Route-level: the real server and the real module declarations and
 * templates, only the backend API mocked.
 */
import { vi } from 'vitest'
import * as cheerio from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { injectWithCrumb } from '#/test-helpers/csrf.js'
import { approvalSection } from '#/test-helpers/approval-summary.js'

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
  recordWorkItemDecision,
  confirmWorkItemApplicantContact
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

  /** GET where a response redirected to, carrying its session cookie. */
  async function followRedirect(response) {
    const cookie = []
      .concat(response.headers['set-cookie'] ?? [])
      .map((header) => header.split(';')[0])
      .join('; ')
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: response.headers.location,
      headers: { cookie }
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
    test('has the submission reference caption and "-" for the charge, with no location or submission date', async () => {
      const $ = await detailPage()

      expect($('[data-testid="withdraw-overseas-site-detail"]')).toHaveLength(1)
      // RA-936: the submission reference is captioned under the breadcrumb.
      expect(squash($('[data-testid="case-header-caption"]').text())).toBe(
        'Submission reference SUB-2026-0003'
      )
      expect(
        squash($('[data-testid="case-header-accreditation-ref"]').text())
      ).toBe('IYC-ORS-2026-00005')
      expect(squash($('[data-testid="case-header-title"]').text())).toBe(
        'Denmark PR (007)'
      )
      const meta = $(
        '[data-testid="case-header-meta"] .app-case-header__meta-item'
      )
        .map((_, el) => squash($(el).text()))
        .get()
      expect(meta).toEqual([
        'Application type: Withdraw approved ORS',
        'Application status: Not started',
        'Assigned to: Unassigned',
        `Due date: ${NO_VALUE}`,
        'Accreditation number: ACC-REP-PL-0007',
        'Material: Plastic',
        'Charge: -',
        'Payment date: -'
      ])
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
      expect($('[data-testid="application-valid-to"]')).toHaveLength(0)
    })

    test('shows the valid-to date once the withdrawal is approved (RA-812 AC06)', async () => {
      const item = aWithdrawal({ stateId: 'approved-pending-contact' })
      item.payload.effectiveDate = '2026-12-01'

      const $ = await detailPage(item)

      expect(
        squash($('[data-testid="app-detail-value-valid-to"]').text())
      ).toBe('1 December 2026')
      expect(
        squash($('[data-testid="app-detail-row-valid-to"] dt').text())
      ).toBe('Valid to date')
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

    test('shows no payment date, as none is taken (AC4b)', async () => {
      const item = aWithdrawal({ stateId: 'duly-made' })

      const $ = await detailPage(item)

      const meta = $(
        '[data-testid="case-header-meta"] .app-case-header__meta-item'
      )
        .map((_, el) => squash($(el).text()))
        .get()
      expect(meta).toContain('Payment date: -')
      expect(meta).toContain('Charge: -')
    })
  })

  describe('Duly make (AC4)', () => {
    function dulyMakeDetails() {
      return {
        ok: true,
        details: {
          workItemId: ID,
          chargePence: 0,
          takesPaymentDate: false,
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

    test('asks for no payment date and shows the charge and payment reference as "-"', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aWithdrawal() })
      getDulyMakeDetails.mockResolvedValue(dulyMakeDetails())

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: DULY_MAKE_URL
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(0)
      expect(squash($('[data-testid="duly-making-lead"]').text())).toBe(
        'There is no charge for this application, so there is no payment date to add.'
      )
      expect(
        squash($('[data-testid="duly-making-charge-amount"]').text())
      ).toBe('-')
      expect(
        squash($('[data-testid="duly-making-payment-reference"]').text())
      ).toBe('-')
      // RA-893: a charged or uncharged sibling is not listed here.
      expect($('[data-testid="duly-making-related"]')).toHaveLength(0)
    })

    test('sends no payment date', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aWithdrawal() })
      getDulyMakeDetails.mockResolvedValue(dulyMakeDetails())
      dulyMakeWorkItem.mockResolvedValue({
        ok: true,
        workItem: aWithdrawal({ stateId: 'duly-made' })
      })

      await postForm(DULY_MAKE_URL, '')

      expect(dulyMakeWorkItem).toHaveBeenCalledTimes(1)
      expect(dulyMakeWorkItem.mock.calls[0][0].paymentDate).toBeNull()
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
      expect(recordWorkItemDecision).toHaveBeenCalled()
      const [args] = recordWorkItemDecision.mock.calls[0]
      expect(args).toMatchObject({
        workItemId: ID,
        outcome: 'approved',
        effectiveDate: '2026-12-01'
      })
      expect(applyWorkItemAction).not.toHaveBeenCalled()
    })

    // RA-812 AC01-AC03
    test('labels the date "Valid to date" and opens it empty (AC02)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })

      const { result } = await server.inject({
        method: 'GET',
        url: DECISION_URL
      })

      const $ = cheerio.load(result)
      expect(
        squash($('[data-testid="log-decision-effective-date-group"]').text())
      ).toContain('Valid to date')
      for (const part of ['day', 'month', 'year']) {
        expect($(`#effective-date-${part}`).val() ?? '').toBe('')
      }
    })

    test('approving without a date asks for the valid to date (AC01)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })

      const { result, statusCode } = await postForm(
        DECISION_URL,
        'decision=approved'
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(
        squash(
          cheerio.load(result)('[data-testid="effective-date-error"]').text()
        )
      ).toContain('Enter the valid to date')
      expect(recordWorkItemDecision).not.toHaveBeenCalled()
    })

    test('a valid to date before the submission date is accepted (AC03)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })
      recordWorkItemDecision.mockResolvedValue({
        ok: true,
        workItem: anItemIn('approved-pending-contact')
      })

      await postForm(
        DECISION_URL,
        'decision=approved&effective-date-day=1&effective-date-month=1&effective-date-year=2026'
      )

      expect(recordWorkItemDecision.mock.calls[0][0].effectiveDate).toBe(
        '2026-01-01'
      )
    })

    // RA-932 section 4: as every other type, the approval returns to the
    // application page, whose pending-contact banner (with the Application
    // reference) and Confirm applicant contact button take it on.
    test('an approval returns to the application page with the "Application approved" banner and Confirm applicant contact (RA-932 section 4)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })
      recordWorkItemDecision.mockResolvedValue({
        ok: true,
        workItem: anItemIn('approved-pending-contact')
      })
      const posted = await postForm(
        DECISION_URL,
        'decision=approved&effective-date-day=1&effective-date-month=12&effective-date-year=2026'
      )

      expect(posted.statusCode).toBe(statusCodes.redirect)
      expect(posted.headers.location).toBe(DETAIL_URL)

      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('approved-pending-contact')
      })
      const $ = await followRedirect(posted)
      const banner = squash(
        $('[data-testid="standard-lifecycle-pending-contact-banner"]').text()
      )
      expect(banner).toContain('Application approved')
      expect(
        squash(
          $('[data-testid="standard-lifecycle-application-reference"]').text()
        )
      ).toBe('Application reference: IYC-ORS-2026-00005')
      expect(
        squash($('[data-testid="confirm-applicant-contact-cta"]').text())
      ).toBe('Confirm applicant contact')
      expect($('[data-testid="work-item-flash-banner"]')).toHaveLength(0)
    })

    // RA-932 section 4: browser Back after a decision reloads a page reached
    // before it. For an item now awaiting contact it goes back to the
    // application page with no red banner: the pending-contact banner says
    // where the application is.
    test.each([
      ['Make determination', 'approved-pending-contact', DECISION_URL],
      ['Make determination', 'rejected-pending-contact', DECISION_URL],
      ['Duly make', 'approved-pending-contact', DULY_MAKE_URL],
      ['Duly make', 'rejected-pending-contact', DULY_MAKE_URL]
    ])(
      'Back to %s for an item %s shows the application page with no error banner',
      async (_page, stateId, url) => {
        getWorkItem.mockResolvedValue({ ok: true, workItem: anItemIn(stateId) })

        const response = await server.inject({ method: 'GET', url })

        expect(response.statusCode).toBe(statusCodes.redirect)
        expect(response.headers.location).toBe(DETAIL_URL)
        const $ = await followRedirect(response)
        expect($('[data-testid="work-item-flash-banner"]')).toHaveLength(0)
        expect(
          $('[data-testid="standard-lifecycle-pending-contact-banner"]')
        ).toHaveLength(1)
      }
    )

    test('Make determination for an item otherwise not decidable still says why', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('submitted')
      })

      const response = await server.inject({ method: 'GET', url: DECISION_URL })

      expect(response.headers.location).toBe(DETAIL_URL)
      const $ = await followRedirect(response)
      expect(
        squash($('[data-testid="work-item-flash-banner"]').text())
      ).toContain(
        'A decision cannot be logged for this application from its current state.'
      )
    })

    test('marks the form to clear a typed date on Refused (AC09)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })

      const { result } = await server.inject({
        method: 'GET',
        url: DECISION_URL
      })

      const form = cheerio.load(result)('[data-testid="log-decision-form"]')
      expect(form.attr('data-module')).toBe('app-decision-form')
      expect(form.attr('data-clear-date-on-refusal')).toBeDefined()
    })

    test('a refusal lands on the detail page (RA-812 decision 3)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })
      recordWorkItemDecision.mockResolvedValue({
        ok: true,
        workItem: anItemIn('rejected-pending-contact')
      })

      const { statusCode, headers } = await postForm(
        DECISION_URL,
        'decision=rejected'
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(DETAIL_URL)
      expect(
        recordWorkItemDecision.mock.calls[0][0].effectiveDate ?? null
      ).toBeNull()
    })

    test('a refusal re-rendered with errors clears the typed date (AC09)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItemIn('assessment-started')
      })

      const { result, statusCode } = await postForm(
        DECISION_URL,
        `decision=rejected&decisionNote=${'x'.repeat(5001)}&effective-date-day=1&effective-date-month=12&effective-date-year=2026`
      )

      expect(statusCode).toBe(statusCodes.badRequest)
      const $ = cheerio.load(result)
      for (const part of ['day', 'month', 'year']) {
        expect($(`#effective-date-${part}`).val() ?? '').toBe('')
      }
    })
  })

  // RA-812: the RA-795 design's presentation of a withdrawal.
  describe('valid to date (RA-812)', () => {
    function withEffectiveDate(stateId, extra = {}) {
      const item = aWithdrawal({
        stateId,
        assignedToName: 'Test Standard User'
      })
      item.payload.effectiveDate = '2026-12-01'
      return { ...item, ...extra }
    }

    test('awaiting contact: "Application approved" with the Application reference, and "Change valid to date" (AC11, RA-932 section 4)', async () => {
      const $ = await detailPage(withEffectiveDate('approved-pending-contact'))

      const banner = squash(
        $('[data-testid="standard-lifecycle-pending-contact-banner"]').text()
      )
      expect(banner).toContain('Application approved')
      expect(banner).toContain(
        "Contact the applicant to tell them that their application has been approved and then confirm that you've contacted them."
      )
      expect(banner).not.toContain('Request')
      expect(
        squash(
          $('[data-testid="standard-lifecycle-application-reference"]').text()
        )
      ).toBe('Application reference: IYC-ORS-2026-00005')
      // RA-936: then the submission reference.
      expect(
        squash(
          $('[data-testid="standard-lifecycle-submission-reference"]').text()
        )
      ).toBe('Submission reference: SUB-2026-0003')
      expect(squash($('[data-testid="change-valid-from-link"]').text())).toBe(
        'Change valid to date'
      )
      expect($('[data-testid="approval-summary"]')).toHaveLength(0)
    })

    test('the Change valid to date page is captioned with the Application reference (RA-932 section 4)', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: withEffectiveDate('approved-pending-contact')
      })
      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: `/work-items/withdraw-overseas-site/${ID}/change-valid-from`
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect(squash($('h1').text())).toBe('Change valid to date')
      expect(squash($('[data-testid="app-heading-caption"]').text())).toBe(
        'Application reference IYC-ORS-2026-00005'
      )
    })

    test('a refusal awaiting contact: "Application refused" with the Application reference, and no valid to date (AC10, RA-932 section 4)', async () => {
      const $ = await detailPage(withEffectiveDate('rejected-pending-contact'))

      const banner = squash(
        $('[data-testid="standard-lifecycle-pending-contact-banner"]').text()
      )
      expect(banner).toContain('Application refused')
      expect(banner).toContain(
        "Contact the applicant to tell them that their application has been refused and then confirm that you've contacted them."
      )
      expect(banner).not.toContain('Request')
      expect(
        squash(
          $('[data-testid="standard-lifecycle-application-reference"]').text()
        )
      ).toBe('Application reference: IYC-ORS-2026-00005')
      // RA-937: a refusal shows both references.
      expect(
        squash(
          $('[data-testid="standard-lifecycle-submission-reference"]').text()
        )
      ).toBe('Submission reference: SUB-2026-0003')
      expect($('[data-testid="application-valid-to"]')).toHaveLength(0)
      expect($('[data-testid="change-valid-from-link"]')).toHaveLength(0)
    })

    test('granted: the Application approval section leads the tab and carries the valid to date (AC06, RA-932 section 4)', async () => {
      const $ = await detailPage(
        withEffectiveDate('approved', {
          // Newest first, as management-be returns the history (RA-568).
          auditLog: [
            {
              action: 'valid-from-changed',
              createdBy: 'u-2',
              createdByName: 'Bob Caseworker',
              details: { effectiveDate: '2026-12-01' }
            },
            {
              action: 'determination-made',
              createdBy: 'u-1',
              createdByName: 'Alice Caseworker',
              details: { outcome: 'approved', effectiveDate: '2026-11-01' }
            },
            {
              action: 'determination-made',
              createdBy: 'u-3',
              createdByName: 'Carol Caseworker',
              details: { outcome: 'approved', effectiveDate: '2026-10-01' }
            }
          ]
        })
      )

      expect(approvalSection($)).toEqual({
        heading: 'Application approval',
        rows: [
          ['Status', 'Granted'],
          ['Approved by', 'Alice Caseworker'],
          ['Valid to date', '1 December 2026']
        ],
        atTop: true
      })
      // The section carries the date, so the separate row is not repeated.
      expect($('[data-testid="application-valid-to"]')).toHaveLength(0)
    })

    test('granted with no named approver: "Not recorded"', async () => {
      const $ = await detailPage(
        withEffectiveDate('approved', {
          auditLog: [
            {
              action: 'determination-made',
              createdBy: 'u-1',
              details: { outcome: 'approved', effectiveDate: '2026-12-01' }
            }
          ]
        })
      )

      expect(squash($('[data-testid="approval-approved-by"]').text())).toBe(
        'Not recorded'
      )
    })

    test('a refused case shows no Application approval section', async () => {
      const $ = await detailPage(withEffectiveDate('rejected'))

      expect(approvalSection($)).toBeNull()
      expect($('[data-testid="application-valid-to"]')).toHaveLength(0)
    })

    // RA-932 section 4: the one-time "Applicant contacted" banner says the site
    // has left the accreditation; the refusal's copy is unchanged.
    test.each([
      [
        'approved-pending-contact',
        'approved',
        'The applicant has been contacted and the overseas reprocessing site has been withdrawn from their accreditation.'
      ],
      [
        'rejected-pending-contact',
        'rejected',
        'The applicant has been contacted and the overseas reprocessing site stays on their accreditation.'
      ]
    ])(
      'confirming contact on a %s withdrawal says what happened to the ORS',
      async (stateId, closedStateId, text) => {
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: withEffectiveDate(stateId)
        })
        confirmWorkItemApplicantContact.mockResolvedValue({
          ok: true,
          workItem: withEffectiveDate(closedStateId)
        })

        const posted = await postForm(
          `/work-items/withdraw-overseas-site/${ID}/confirm-contact`,
          'applicantContacted=yes'
        )
        expect(posted.statusCode).toBe(statusCodes.redirect)
        expect(posted.headers.location).toBe(DETAIL_URL)
        const cookie = []
          .concat(posted.headers['set-cookie'] ?? [])
          .map((header) => header.split(';')[0])
          .join('; ')
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: withEffectiveDate(closedStateId)
        })
        const followed = await server.inject({
          method: 'GET',
          url: DETAIL_URL,
          headers: { cookie }
        })
        const banner = squash(
          cheerio
            .load(followed.result)('[data-testid="work-item-flash-banner"]')
            .text()
        )

        expect(banner).toContain('Applicant contacted')
        expect(banner).toContain(text)
      }
    )
  })
})
