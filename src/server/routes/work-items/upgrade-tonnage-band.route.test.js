/**
 * RA-499 / RA-838. A tonnage band upgrade (`upgrade-tonnage-band`) work item
 * is an in-year change with no site: the Applications list renders it with
 * the in-year change card ("Upgrade tonnage", "(1 request)"), the Tonnage
 * filter finds it, and its detail page has the organisation header with the
 * charge and payment date, the in-year change tabs, a Previous |
 * Requested tonnage band summary, and the Standard lifecycle with a payment
 * date, no valid from date, no Query and the "Request" banners.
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
  getAccreditationSummary,
  getRelatedWorkItems,
  getWorkItem,
  getWorkItems,
  applyWorkItemAction,
  addWorkItemNote,
  getDulyMakeDetails,
  recordWorkItemDecision,
  confirmWorkItemApplicantContact
} = await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '83800001-0000-4000-8000-000000000001'
const DETAIL_URL = `/work-items/${ID}`
const DULY_MAKE_URL = `/work-items/upgrade-tonnage-band/${ID}/duly-make`
const DECISION_URL = `/work-items/upgrade-tonnage-band/${ID}/decision`
const CONFIRM_URL = `/work-items/upgrade-tonnage-band/${ID}/confirm-contact`
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const NO_VALUE = '-'

const squash = (text) => text.replace(/\s+/g, ' ').trim()

/** A request as the operator backend sends it and management-be stores it. */
function aTonnageItem({ stateId = 'submitted', assignedToName = null } = {}) {
  return {
    id: ID,
    typeId: 'upgrade-tonnage-band',
    stateId,
    templateVersion: 'v1',
    submittedAt: '2027-02-11T10:00:00Z',
    lastModifiedAt: '2027-02-11T10:00:00Z',
    assignedToId: assignedToName ? 'test-standard-id' : null,
    assignedToName,
    payload: {
      operatorRequestId: 'request-ton-1',
      operatorOrganisationId: '665f1c2e9b1e8a0012345678',
      accreditationApplicationId: 'app-ton-500511-2026',
      organisationName: 'Berlin steel GmbH',
      operatorOrgNumber: 500511,
      registrationReference: 'R26EX5005110001PL',
      accreditationReference: 'A26EX5005110001PL',
      material: 'Plastic',
      accreditationYear: 2026,
      nation: 'England',
      wasteProcessingType: 'reprocessor',
      chargePence: 173800,
      paymentReference: 'PR/PK/REP/500511',
      submittedBy: { fullName: 'Oliver Grant', jobTitle: 'Compliance Manager' },
      tonnageBand: { fromBand: 'UpTo500', toBand: 'UpTo5000' },
      submissionReference: 'SUB-2026-0101',
      submissionSize: 1,
      applicationReference: 'IYC-TON-2026-0021'
    },
    availableActions: []
  }
}

let server

describe('RA-499 / RA-838: tonnage band upgrade applications', () => {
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

  async function detailPage(workItem = aTonnageItem()) {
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

  async function followRedirect(posted) {
    expect(posted.statusCode).toBe(statusCodes.redirect)
    expect(posted.headers.location).toBe(DETAIL_URL)
    const cookie = []
      .concat(posted.headers['set-cookie'] ?? [])
      .map((header) => header.split(';')[0])
      .join('; ')
    const followed = await server.inject({
      method: 'GET',
      url: DETAIL_URL,
      headers: { cookie }
    })
    return cheerio.load(followed.result)
  }

  // RA-499 AC01–AC06.
  describe('Applications list', () => {
    async function listPage(url = '/work-items') {
      getWorkItems.mockResolvedValue({
        ok: true,
        items: [aTonnageItem()],
        totalCount: 1,
        page: 1,
        pageSize: 20
      })
      const { result, statusCode } = await server.inject({ method: 'GET', url })
      expect(statusCode).toBe(statusCodes.ok)
      return cheerio.load(result)
    }

    test('the card shows "Upgrade tonnage", the submission with "(1 request)", and the organisation, with no site or registration number', async () => {
      const $ = await listPage()
      const card = $(`[data-work-item-id="${ID}"]`)

      expect(
        squash(card.find(`[data-testid="work-item-link-${ID}"]`).text())
      ).toBe('IYC-TON-2026-0021')
      expect(squash(card.find('[data-testid="request-type"]').text())).toBe(
        'Application type: Upgrade tonnage'
      )
      expect(
        squash(card.find('[data-testid="submission-reference"]').text())
      ).toBe('SUB-2026-0101 (1 request)')
      expect(squash(card.find('[data-testid="application-org"]').text())).toBe(
        'Berlin steel GmbH (500511): Plastic (Reprocessor)'
      )
      expect(card.find('[data-testid="application-site"]')).toHaveLength(0)
      expect(
        card.find('[data-testid="application-registration"]')
      ).toHaveLength(0)
      expect(
        squash(card.find(`[data-testid="work-item-state-tag-${ID}"]`).text())
      ).toBe('Not started')
      expect(card.text()).toContain('Submitted on:')
      expect(card.hasClass('app-application-card--in-year-change')).toBe(true)
    })

    test('the Upgrade tonnage filter asks management-be for this type', async () => {
      await listPage(
        '/work-items?applicationType=tonnage-band-upgrade&filtersApplied=1'
      )

      expect(getWorkItems).toHaveBeenCalledWith(
        expect.objectContaining({ typeIds: ['upgrade-tonnage-band'] })
      )
    })
  })

  // RA-838 AC10.
  describe('detail page', () => {
    test('has the organisation header with the charge and payment date, and no submitted date', async () => {
      const item = aTonnageItem()
      item.payload.paymentDate = '2027-02-12'
      const $ = await detailPage(item)

      expect($('[data-testid="upgrade-tonnage-band-detail"]')).toHaveLength(1)
      // RA-936: the submission reference is captioned under the breadcrumb.
      expect(squash($('[data-testid="case-header-caption"]').text())).toBe(
        'Submission reference SUB-2026-0101'
      )
      expect(
        squash($('[data-testid="case-header-accreditation-ref"]').text())
      ).toBe('IYC-TON-2026-0021')
      expect(squash($('[data-testid="case-header-org-name"]').text())).toBe(
        'Berlin steel GmbH'
      )
      expect(squash($('[data-testid="case-header-org-id"]').text())).toBe(
        '500511'
      )
      const meta = $(
        '[data-testid="case-header-meta"] .app-case-header__meta-item'
      )
        .map((_, el) => squash($(el).text()))
        .get()
      expect(meta).toEqual([
        'Application type: Upgrade tonnage',
        'Application status: Not started',
        'Assigned to: Unassigned',
        `Due date: ${NO_VALUE}`,
        'Accreditation number: A26EX5005110001PL',
        'Material: Plastic',
        'Charge: £1,738.00',
        'Payment date: 12 Feb 2027'
      ])
    })

    test('has the in-year change tabs, with Application summary active and one related application', async () => {
      const $ = await detailPage()
      const tabs = $('[data-testid="case-tabs"] [data-testid^="tab-"]')
        .map((_, el) => ({
          key: $(el).attr('data-testid').replace(/^tab-/, ''),
          text: squash($(el).text()),
          href: $(el).attr('href') ?? null
        }))
        .get()

      expect(tabs).toEqual([
        {
          key: 'application-summary',
          text: 'Application summary',
          href: null
        },
        {
          key: 'accreditation-summary',
          text: 'Accreditation summary',
          href: `${DETAIL_URL}/accreditation-summary`
        },
        {
          key: 'related-requests',
          text: 'Related change applications (1)',
          href: `${DETAIL_URL}/related-requests`
        },
        {
          key: 'application-history',
          text: 'Application history',
          href: `${DETAIL_URL}/audit-log`
        }
      ])
      expect($('[data-testid="work-item-actions"]')).toHaveLength(0)
    })

    test.each(['submitted', 'duly-made', 'assessment-started'])(
      'offers no Query in a %s application assigned to the user',
      async (stateId) => {
        const $ = await detailPage(
          aTonnageItem({ stateId, assignedToName: 'Test Standard User' })
        )
        expect($('[data-testid="action-query"]')).toHaveLength(0)
      }
    )

    test('the Request summary compares the tonnage band, Previous against Requested, with no Changed tag', async () => {
      const $ = await detailPage()

      expect(
        squash($('[data-testid="application-details-heading"]').text())
      ).toBe('Application details')
      const table = $('[data-testid="upgrade-tonnage-band-table"]')
      expect(
        table
          .find('thead th')
          .map((_, el) => [[$(el).attr('scope'), squash($(el).text())]])
          .get()
      ).toEqual([
        ['col', 'Detail'],
        ['col', 'Previous'],
        ['col', 'Requested']
      ])
      const row = $('[data-testid="upgrade-tonnage-band-row-tonnage-band"]')
      expect(squash(row.find('th[scope="row"]').text())).toBe('Tonnage band')
      expect(row.attr('data-changed')).toBe('true')
      expect(
        squash(
          $('[data-testid="upgrade-tonnage-band-previous-tonnage-band"]').text()
        )
      ).toBe('Up to 500 tonnes')
      const requested = $(
        '[data-testid="upgrade-tonnage-band-requested-tonnage-band"]'
      )
      expect(squash(requested.text())).toBe('Up to 5,000 tonnes')
      expect(requested.find('strong')).toHaveLength(1)
      expect(row.find('.govuk-tag')).toHaveLength(0)
    })

    test('the Accreditation summary tab reads the accreditation', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aTonnageItem() })
      getAccreditationSummary.mockResolvedValue({ ok: false, status: 503 })

      const { statusCode } = await server.inject({
        method: 'GET',
        url: `${DETAIL_URL}/accreditation-summary`
      })

      expect(statusCode).toBe(statusCodes.ok)
      expect(getAccreditationSummary).toHaveBeenCalledWith(
        expect.objectContaining({ workItemId: ID })
      )
    })
  })

  // RA-838 AC11: as a single-application ORS submission.
  describe('Related change applications tab', () => {
    test('lists the request itself, not linked, with no site line', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aTonnageItem() })
      getAccreditationSummary.mockResolvedValue({ ok: false, status: 503 })
      getRelatedWorkItems.mockResolvedValue({
        ok: true,
        related: {
          totalCount: 1,
          page: 1,
          pageSize: 10,
          items: [
            {
              id: ID,
              typeId: 'upgrade-tonnage-band',
              stateId: 'submitted',
              applicationReference: 'IYC-TON-2026-0021',
              siteName: null,
              orsId: null,
              selected: null,
              chargePence: 173800
            }
          ]
        }
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: `${DETAIL_URL}/related-requests`
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect(squash($('[data-testid="related-requests-heading"]').text())).toBe(
        'Related change applications (1)'
      )
      const rows = $('[data-testid="related-requests-row"]')
      expect(rows).toHaveLength(1)
      const text = (key) =>
        squash(rows.find(`[data-testid="related-requests-${key}"]`).text())
      expect(
        rows.find('[data-testid="related-requests-reference"]').is('strong')
      ).toBe(true)
      expect(rows.find('a')).toHaveLength(0)
      // RA-497: no site, so no site line (neither the dash nor its line break).
      expect(rows.find('[data-testid="related-requests-site"]')).toHaveLength(0)
      expect(rows.find('br')).toHaveLength(0)
      expect({
        reference: text('reference'),
        type: text('type'),
        charge: text('charge'),
        status: text('status')
      }).toEqual({
        reference: 'IYC-TON-2026-0021',
        type: 'Upgrade tonnage',
        charge: '£1,738.00',
        status: 'Not started'
      })
    })
  })

  describe('duly making', () => {
    test('shows the charge and payment reference and asks for the payment date', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aTonnageItem() })
      getDulyMakeDetails.mockResolvedValue({
        ok: true,
        details: { workItemId: ID, chargePence: 173800, takesPaymentDate: true }
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: DULY_MAKE_URL
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect(
        squash($('[data-testid="duly-making-charge-amount"]').text())
      ).toBe('£1,738.00')
      expect(
        squash($('[data-testid="duly-making-payment-reference"]').text())
      ).toBe('PR/PK/REP/500511')
      expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(1)
    })
  })

  describe('determination and applicant contact', () => {
    function anItemIn(stateId) {
      return aTonnageItem({ stateId, assignedToName: 'Test Standard User' })
    }

    test('the Make determination page asks for no valid from date and offers no Query', async () => {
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
      expect($('[data-testid="log-decision-form"]').attr('action')).toBe(
        DECISION_URL
      )
      expect(
        $('[data-testid="log-decision-effective-date-group"]')
      ).toHaveLength(0)
      expect($('input[name="decision"][value="query"]')).toHaveLength(0)
    })

    test('approving records the decision with no valid from date', async () => {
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
        'decision=approved&decisionNote=Fine'
      )

      expect(statusCode).toBe(statusCodes.redirect)
      const [args] = recordWorkItemDecision.mock.calls[0]
      expect(args).toMatchObject({ workItemId: ID, outcome: 'approved' })
      expect(args.effectiveDate ?? null).toBeNull()
      expect(applyWorkItemAction).not.toHaveBeenCalled()
    })

    test.each([
      [
        'approved-pending-contact',
        'Application approved',
        "Contact the applicant to tell them that their application has been approved and then confirm that you've contacted them."
      ],
      [
        'rejected-pending-contact',
        'Application refused',
        "Contact the applicant to tell them that their application has been refused and then confirm that you've contacted them."
      ]
    ])(
      'awaiting contact (%s): "%s" with the Application reference, and no valid from date link (RA-932 section 4)',
      async (stateId, title, text) => {
        const $ = await detailPage(anItemIn(stateId))

        const banner = squash(
          $('[data-testid="standard-lifecycle-pending-contact-banner"]').text()
        )
        expect(banner).toContain(title)
        expect(banner).toContain(text)
        expect(banner).not.toContain('Request')
        expect(
          squash(
            $('[data-testid="standard-lifecycle-application-reference"]').text()
          )
        ).toBe('Application reference: IYC-TON-2026-0021')
        // RA-936 / RA-937: then the submission reference, refusals included.
        expect(
          squash(
            $('[data-testid="standard-lifecycle-submission-reference"]').text()
          )
        ).toBe('Submission reference: SUB-2026-0101')
        expect(
          $('[data-testid="confirm-applicant-contact-cta"]').attr('href')
        ).toBe(CONFIRM_URL)
        expect($('[data-testid="change-valid-from-link"]')).toHaveLength(0)
      }
    )

    test.each([
      [
        'approved-pending-contact',
        'approved',
        'Applicant contacted',
        'The applicant has been contacted. The tonnage band has been updated on their accreditation.',
        'Granted',
        // RA-932 section 4: granted, the Application approval section leads the
        // tab, with no date row (it takes no date).
        {
          heading: 'Application approval',
          rows: [
            ['Status', 'Granted'],
            ['Approved by', 'Not recorded']
          ],
          atTop: true
        }
      ],
      [
        'rejected-pending-contact',
        'rejected',
        'Applicant contacted',
        'The applicant has been contacted. The tonnage band has not been updated on their accreditation.',
        'Refused',
        null
      ]
    ])(
      'confirming contact on a %s request says it is %s',
      async (stateId, closedStateId, title, text, status, section) => {
        getWorkItem.mockResolvedValue({ ok: true, workItem: anItemIn(stateId) })
        confirmWorkItemApplicantContact.mockResolvedValue({
          ok: true,
          workItem: anItemIn(closedStateId)
        })

        const posted = await postForm(CONFIRM_URL, 'applicantContacted=yes')
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anItemIn(closedStateId)
        })
        const $ = await followRedirect(posted)

        const banner = squash(
          $('[data-testid="work-item-flash-banner"]').text()
        )
        expect(banner).toContain(title)
        expect(banner).toContain(text)
        expect(squash($('[data-testid="case-header-status"]').text())).toBe(
          status
        )
        expect(approvalSection($)).toEqual(section)
      }
    )
  })
})
