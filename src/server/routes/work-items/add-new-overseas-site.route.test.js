/**
 * RA-659 / RA-796. A New registered ORS (`add-new-overseas-site`) work item
 * is an in-year change: the Applications list renders it with the in-year
 * change card (AC4), the In-year change filter includes it (AC5), and its
 * detail page has the ORS case header.
 *
 * Route-level: the real server and the real module declarations and
 * templates, only the backend API mocked.
 */
import { vi } from 'vitest'
import * as cheerio from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { injectWithCrumb } from '#/test-helpers/csrf.js'
import { ACCREDITATION_SUMMARY_REGISTRATION_ONLY } from '#/server/routes/work-items/accreditation-summary.js'

vi.mock(
  '#/server/common/helpers/backend-api/backend-api.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    getWorkItem: vi.fn(),
    getWorkItems: vi.fn(),
    getRelatedWorkItems: vi.fn(),
    getAccreditationSummary: vi.fn(),
    applyWorkItemAction: vi.fn(),
    addWorkItemNote: vi.fn(),
    dulyMakeWorkItem: vi.fn(),
    getDulyMakeDetails: vi.fn(),
    recordWorkItemDecision: vi.fn(),
    confirmWorkItemApplicantContact: vi.fn(),
    raiseWorkItemQuery: vi.fn(),
    continueReviewWorkItem: vi.fn()
  })
)

const {
  getWorkItem,
  getWorkItems,
  getRelatedWorkItems,
  getAccreditationSummary,
  applyWorkItemAction,
  addWorkItemNote,
  dulyMakeWorkItem,
  getDulyMakeDetails,
  recordWorkItemDecision,
  confirmWorkItemApplicantContact,
  raiseWorkItemQuery,
  continueReviewWorkItem
} = await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '65900001-0000-4000-8000-000000000001'
const SIBLING_ID = '65900001-0000-4000-8000-000000000002'
const DETAIL_URL = `/work-items/${ID}`
const DULY_MAKE_URL = `/work-items/add-new-overseas-site/${ID}/duly-make`
const DECISION_URL = `/work-items/add-new-overseas-site/${ID}/decision`
const CONFIRM_URL = `/work-items/add-new-overseas-site/${ID}/confirm-contact`
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const NO_VALUE = '-'
const squash = (text) => text.replace(/\s+/g, ' ').trim()

/** A new ORS as the operator backend sends it (RA-659). */
function aNewOrsItem({ stateId = 'submitted', assignedToName = null } = {}) {
  return {
    id: ID,
    typeId: 'add-new-overseas-site',
    stateId,
    templateVersion: 'v1',
    submittedAt: '2026-12-02T10:00:00Z',
    lastModifiedAt: '2026-12-02T10:00:00Z',
    assignedToId: assignedToName ? 'test-standard-id' : null,
    assignedToName,
    payload: {
      operatorRequestId: 'request-1',
      organisationName: 'Delta Green Ltd',
      operatorOrgNumber: 500030,
      registrationReference: 'R26EX0500030001PL',
      material: 'Plastic',
      accreditationYear: 2026,
      wasteProcessingType: 'exporter',
      applicationReference: 'IYC-ORS-2026-00016',
      submissionReference: 'SUB-2026-0009',
      submissionSize: 2,
      chargePence: 0,
      paymentReference: 'IYC-ORS-2026-00016',
      submittedBy: { fullName: 'Jane Smith' },
      site: {
        siteId: -1,
        orsId: '016',
        selected: false,
        siteName: 'Lisbon Plastics',
        addressLine1: '1 Rua Nova',
        townOrCity: 'Lisbon',
        stateOrRegion: 'Lisboa',
        postcode: '1100-148',
        country: 'Portugal',
        coordinates: '38.7223, -9.1393',
        contactName: 'Ana Silva',
        contactEmail: 'ana@example.com',
        contactPhone: '+351 21 000 0000',
        operationCodes: ['R3', 'R13'],
        chargePence: 0
      }
    },
    availableActions: []
  }
}

function aPage(items) {
  return { ok: true, items, totalCount: items.length, page: 1, pageSize: 20 }
}

let server

describe('RA-659 / RA-796: New registered ORS applications', () => {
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

  // RA-796 AC4.
  test('the list card shows the submission, reference, organisation, material, site, request type, assignee and status', async () => {
    getWorkItems.mockResolvedValue(
      aPage([aNewOrsItem({ assignedToName: 'Casey Worker' })])
    )

    const { result } = await server.inject({
      method: 'GET',
      url: '/work-items?assigneeMode=any'
    })
    const $ = cheerio.load(result)
    const card = $(`[data-work-item-id="${ID}"]`)
    const text = squash(card.text())

    expect(squash(card.find('[data-testid="request-type"]').text())).toBe(
      'Application type: New registered ORS'
    )
    expect(squash(card.find('[data-testid="application-site"]').text())).toBe(
      'Lisbon Plastics (016)'
    )
    expect(
      squash(card.find('[data-testid="submission-reference"]').text())
    ).toBe('SUB-2026-0009 (2 requests)')
    expect(card.find(`a[href="/work-items/${ID}"]`).text()).toContain(
      'IYC-ORS-2026-00016'
    )
    expect(text).toContain('Delta Green Ltd')
    expect(text).toContain('500030')
    expect(text).toContain('Plastic')
    expect(text).toContain('Casey Worker')
    expect(text).toContain('Submitted on:')
    expect(
      squash(card.find(`[data-testid="work-item-state-tag-${ID}"]`).text())
    ).toBe('Not started')
  })

  // RA-796 AC5: the In-year change filter's ORS option sends the new type.
  test('the In-year change ORS filter includes the new type', async () => {
    getWorkItems.mockResolvedValue(aPage([]))

    await server.inject({
      method: 'GET',
      url: '/work-items?applicationType=in-year-change&inYearChange=ors&filtersApplied=1'
    })

    expect(getWorkItems.mock.calls[0][0].typeIds).toContain(
      'add-new-overseas-site'
    )
  })

  test('the detail page has the ORS case header', async () => {
    getWorkItem.mockResolvedValue({ ok: true, workItem: aNewOrsItem() })

    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: `/work-items/${ID}`
    })

    expect(statusCode).toBe(statusCodes.ok)
    const $ = cheerio.load(result)
    expect($('[data-testid="add-new-overseas-site-detail"]')).toHaveLength(1)
    expect(squash($('[data-testid="case-header-caption"]').text())).toBe(
      'IYC-ORS-2026-00016'
    )
    expect(squash($('[data-testid="case-header-title"]').text())).toBe(
      'Lisbon Plastics (016)'
    )
    expect(squash($('[data-testid="case-header-location"]').text())).toBe(
      '1 Rua Nova, Lisbon, Portugal'
    )
    expect(squash($('[data-testid="case-header-request-type"]').text())).toBe(
      'New registered ORS'
    )
    // Not the generic application details: its own summary is RA-797's.
    expect($('main').text()).not.toContain('Sampling and inspection plan')
  })

  async function detailPage(workItem = aNewOrsItem(), url = DETAIL_URL) {
    getWorkItem.mockResolvedValue({ ok: true, workItem })
    const { result, statusCode } = await server.inject({ method: 'GET', url })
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

  // RA-797 AC1.
  test('the header has the Registration number and "-" for the charge and payment date', async () => {
    const $ = await detailPage()

    const meta = $(
      '[data-testid="case-header-meta"] .app-case-header__meta-item'
    )
      .map((_, el) => squash($(el).text()))
      .get()
    expect(meta).toEqual([
      'Application type: New registered ORS',
      'Status: Not started',
      'Assigned to: Unassigned',
      `Due date: ${NO_VALUE}`,
      'Registration number: R26EX0500030001PL',
      'Location: 1 Rua Nova, Lisbon, Portugal',
      'Material: Plastic',
      'Charge: -',
      'Payment date: -',
      'Submitted by: Jane Smith',
      'Submitted on: 02 Dec 2026'
    ])
  })

  // RA-659: an accredited operator's mixed submission, which also holds
  // accreditation items carries the accreditation's reference.
  test('a mixed submission still shows the Registration number', async () => {
    const workItem = aNewOrsItem()
    workItem.payload.accreditationReference = 'ACC-PL-0001'
    const $ = await detailPage(workItem)

    const header = squash($('[data-testid="case-header-meta"]').text())
    expect(header).toContain('Registration number: R26EX0500030001PL')
    expect(header).not.toContain('Accreditation number')
  })

  // A mixed submission's applicant comes from the accreditation, whose
  // registration reference may be null: the header shows "-", not a blank.
  test('a mixed submission with no registration reference shows "-"', async () => {
    const workItem = aNewOrsItem()
    workItem.payload.accreditationReference = 'ACC-PL-0001'
    delete workItem.payload.registrationReference
    const $ = await detailPage(workItem)

    const meta = $(
      '[data-testid="case-header-meta"] .app-case-header__meta-item'
    )
      .map((_, el) => squash($(el).text()))
      .get()
    expect(meta).toContain(`Registration number: ${NO_VALUE}`)
    expect(meta.join(' ')).not.toContain('Accreditation number')
  })

  test('has the four ORS tabs, with Application summary active', async () => {
    const $ = await detailPage()

    const tabs = $('[data-testid="case-tabs"] [data-testid^="tab-"]')
      .map((_, el) => ({
        key: $(el).attr('data-testid').replace(/^tab-/, ''),
        href: $(el).attr('href') ?? null
      }))
      .get()
    expect(tabs).toEqual([
      { key: 'application-summary', href: null },
      {
        key: 'accreditation-summary',
        href: `${DETAIL_URL}/accreditation-summary`
      },
      { key: 'related-requests', href: `${DETAIL_URL}/related-requests` },
      { key: 'application-history', href: `${DETAIL_URL}/audit-log` }
    ])
  })

  // RA-797 AC2: the requested details only, with nothing to compare.
  test('the Application summary lists the requested ORS details only', async () => {
    const $ = await detailPage()

    expect(squash($('[data-testid="requested-details-heading"]').text())).toBe(
      'Requested details'
    )
    const rows = $('[data-testid="requested-details"] .govuk-summary-list__row')
      .map((_, el) => [
        [
          squash($(el).find('dt').text()),
          $(el)
            .find('dd p')
            .map((__, line) => squash($(line).text()))
            .get()
        ]
      ])
      .get()
    expect(rows).toEqual([
      ['ORS ID', ['016']],
      ['Site name', ['Lisbon Plastics']],
      ['Location', ['1 Rua Nova, Lisbon, Lisboa, 1100-148, Portugal']],
      ['Coordinates', ['38.7223, -9.1393']],
      ['Contact name', ['Ana Silva']],
      ['Contact email', ['ana@example.com']],
      ['Contact phone number', ['+351 21 000 0000']],
      ['Operation code', ['R3, R13']]
    ])
    expect($('main').text()).not.toContain('Previous details')
    expect($('main').text()).not.toContain('Current version')
  })

  test('an optional detail the operator left out shows the dash', async () => {
    const item = aNewOrsItem()
    delete item.payload.site.contactPhone
    const $ = await detailPage(item)

    expect(
      squash($('[data-testid="requested-details-contact-phone"]').text())
    ).toBe(NO_VALUE)
  })

  // The tab stays for a registration-only case, with no accreditation
  // details. Its explanatory text is awaiting content review (RA-659).
  test('the Accreditation summary shows no accreditation, without asking the backend', async () => {
    const $ = await detailPage(
      aNewOrsItem(),
      `${DETAIL_URL}/accreditation-summary`
    )

    expect(
      squash($('[data-testid="accreditation-summary-unavailable"]').text())
    ).toBe(ACCREDITATION_SUMMARY_REGISTRATION_ONLY)
    expect($('[data-testid="accreditation-summary-details"]')).toHaveLength(0)
    expect(getAccreditationSummary).not.toHaveBeenCalled()
  })

  test('the Related applications tab lists the sibling new ORSs', async () => {
    getRelatedWorkItems.mockResolvedValue({
      ok: true,
      related: {
        totalCount: 2,
        page: 1,
        pageSize: 10,
        items: [
          {
            id: SIBLING_ID,
            typeId: 'add-new-overseas-site',
            stateId: 'submitted',
            applicationReference: 'IYC-ORS-2026-00017',
            siteName: 'Porto Polymers',
            orsId: '017',
            selected: false,
            chargePence: 0
          }
        ]
      }
    })

    const $ = await detailPage(aNewOrsItem(), `${DETAIL_URL}/related-requests`)

    expect(squash($('[data-testid="related-requests-type"]').text())).toBe(
      'New registered ORS'
    )
    expect($('main').text()).toContain('IYC-ORS-2026-00017')
    expect(getAccreditationSummary).not.toHaveBeenCalled()
  })

  // RA-797 AC3: assignment and due date changes are in the history.
  test('the Application history shows assignment and due date changes', async () => {
    const item = aNewOrsItem({ assignedToName: 'Casey Worker' })
    item.auditLog = [
      {
        id: 'a1',
        action: 'assigned',
        actionDisplayName: 'Assigned',
        createdAt: '2026-12-02T11:00:00Z',
        createdByName: 'Casey Worker',
        details: { assigneeName: 'Casey Worker' }
      },
      {
        id: 'a2',
        action: 'sla-extended',
        actionDisplayName: 'Due date changed',
        createdAt: '2026-12-02T12:00:00Z',
        createdByName: 'Casey Worker',
        details: { reason: 'Waiting for the site' }
      }
    ]
    const $ = await detailPage(item, `${DETAIL_URL}/audit-log`)

    expect(
      $('[data-testid="work-item-audit-log"] li')
        .map((_, el) => $(el).attr('data-action'))
        .get()
    ).toEqual(expect.arrayContaining(['assigned', 'sla-extended']))
  })

  // RA-797 AC4.
  describe('duly making', () => {
    test('asks for no payment date, shows "-" for the charge and payment reference and lists the sibling new ORSs', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aNewOrsItem() })
      const related = (id, ref, name, orsId) => ({
        id,
        typeId: 'add-new-overseas-site',
        stateId: 'submitted',
        applicationReference: ref,
        siteName: name,
        orsId,
        selected: false,
        chargePence: 0
      })
      getDulyMakeDetails.mockResolvedValue({
        ok: true,
        details: {
          workItemId: ID,
          chargePence: 0,
          takesPaymentDate: false,
          relatedWorkItems: [
            related(ID, 'IYC-ORS-2026-00016', 'Lisbon Plastics', '016'),
            related(SIBLING_ID, 'IYC-ORS-2026-00017', 'Porto Polymers', '017')
          ]
        }
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: DULY_MAKE_URL
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect(
        squash($('[data-testid="duly-making-charge-amount"]').text())
      ).toBe('-')
      expect(
        squash($('[data-testid="duly-making-payment-reference"]').text())
      ).toBe('-')
      expect($('[data-testid="duly-making-payment-date"]')).toHaveLength(0)
      expect(
        $('[data-testid="duly-making-related-type"]')
          .map((_, el) => squash($(el).text()))
          .get()
      ).toEqual(['New registered ORS', 'New registered ORS'])
      expect($('main').text()).toContain('IYC-ORS-2026-00017')
    })

    test('duly makes without a payment date', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: aNewOrsItem() })
      getDulyMakeDetails.mockResolvedValue({
        ok: true,
        details: {
          workItemId: ID,
          chargePence: 0,
          takesPaymentDate: false,
          relatedWorkItems: []
        }
      })
      dulyMakeWorkItem.mockResolvedValue({
        ok: true,
        workItem: aNewOrsItem({ stateId: 'duly-made' })
      })

      const posted = await postForm(DULY_MAKE_URL, '')

      expect(dulyMakeWorkItem).toHaveBeenCalledTimes(1)
      expect(dulyMakeWorkItem.mock.calls[0][0].paymentDate).toBeNull()
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: aNewOrsItem({ stateId: 'duly-made' })
      })
      const $ = await followRedirect(posted)
      expect(
        squash($('[data-testid="work-item-flash-banner"]').text())
      ).toContain('The application is now duly made.')
    })
  })

  // RA-797 AC5 - AC8.
  describe('determination and applicant contact', () => {
    const anItemIn = (stateId) =>
      aNewOrsItem({ stateId, assignedToName: 'Test Standard User' })

    test('the Make determination page asks for no valid from date', async () => {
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
      // po9.31: a registration-only change has no accreditation to go stale.
      expect(getAccreditationSummary).not.toHaveBeenCalled()
      expect($('[data-testid="decision-approved"]')).toHaveLength(1)
    })

    test.each([
      ['approved', 'Looks fine'],
      ['approved', ''],
      ['rejected', 'Coordinates are wrong'],
      ['rejected', '']
    ])(
      'records a %s decision with optional notes "%s" and no valid from date',
      async (outcome, note) => {
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anItemIn('assessment-started')
        })
        addWorkItemNote.mockResolvedValue({ ok: true })
        recordWorkItemDecision.mockResolvedValue({
          ok: true,
          workItem: anItemIn(`${outcome}-pending-contact`)
        })

        const { statusCode } = await postForm(
          DECISION_URL,
          `decision=${outcome}&decisionNote=${encodeURIComponent(note)}`
        )

        expect(statusCode).toBe(statusCodes.redirect)
        const [args] = recordWorkItemDecision.mock.calls[0]
        expect(args).toMatchObject({ workItemId: ID, outcome })
        expect(args.effectiveDate ?? null).toBeNull()
        expect(addWorkItemNote).toHaveBeenCalledTimes(note ? 1 : 0)
        expect(applyWorkItemAction).not.toHaveBeenCalled()
      }
    )

    test('a decision awaiting contact is locked: only Confirm applicant contact is offered', async () => {
      const $ = await detailPage(anItemIn('approved-pending-contact'))

      expect(
        $('[data-testid="confirm-applicant-contact-cta"]').attr('href')
      ).toBe(CONFIRM_URL)
      expect($('[data-testid="change-valid-from-link"]')).toHaveLength(0)
      expect($(`a[href="${DECISION_URL}"]`)).toHaveLength(0)
    })

    test.each([
      [
        'approved-pending-contact',
        'approved',
        'The applicant has been contacted and the overseas reprocessing site has been added to their registration.'
      ],
      [
        'rejected-pending-contact',
        'rejected',
        'The applicant has been contacted and the overseas reprocessing site has not been added to their registration.'
      ]
    ])(
      'confirming contact on a %s new ORS says what happened to the site',
      async (stateId, closedStateId, text) => {
        getWorkItem.mockResolvedValue({ ok: true, workItem: anItemIn(stateId) })
        confirmWorkItemApplicantContact.mockResolvedValue({
          ok: true,
          workItem: anItemIn(closedStateId)
        })

        const posted = await postForm(CONFIRM_URL, 'applicantContacted=yes')

        expect(confirmWorkItemApplicantContact).toHaveBeenCalledTimes(1)
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anItemIn(closedStateId)
        })
        const $ = await followRedirect(posted)
        expect(
          squash($('[data-testid="work-item-flash-banner"]').text())
        ).toContain(text)
      }
    )
  })

  // RA-667: a New approved ORS, a new ORS the operator is adding to their
  // accreditation, is charged and carries the accreditation answers.
  describe('a New approved ORS (RA-667)', () => {
    function anApprovedItem() {
      const item = aNewOrsItem()
      item.payload.accreditationReference = 'A26EX0500030001PL'
      item.payload.chargePence = 32800
      item.payload.paymentReference = 'PR/PK/EXP/500030'
      Object.assign(item.payload.site, {
        selected: true,
        country: 'India',
        code1: 'B3011',
        code2: 'B3020',
        repatriatedLoads: 'Returned to the UK.',
        conditionsOfExport: false,
        besEvidence: {
          files: [
            {
              fileId: 'f1',
              filename: 'bes.pdf',
              scanStatus: 'Clean',
              besEvidenceValidFromDate: '2026-01-01',
              besEvidenceExpiryDate: '2027-01-01'
            }
          ]
        },
        chargePence: 32800
      })
      return item
    }

    test('the header has the Accreditation number and the £328.00 charge', async () => {
      const $ = await detailPage(anApprovedItem())

      const meta = $(
        '[data-testid="case-header-meta"] .app-case-header__meta-item'
      )
        .map((_, el) => squash($(el).text()))
        .get()
      expect(meta).toContain('Application type: New approved ORS')
      expect(meta).toContain('Accreditation number: A26EX0500030001PL')
      expect(meta).toContain('Charge: £328.00')
      expect(meta.join(' ')).not.toContain('Registration number')
    })

    // RA-667 review (po9.21): it joins an accreditation, so the tab shows that
    // accreditation, read live, as for the other accreditation changes.
    test('the Accreditation summary shows the accreditation it joins', async () => {
      getAccreditationSummary.mockResolvedValueOnce({
        ok: true,
        accreditation: {
          organisationName: 'Acme Recycling Ltd',
          organisationNumber: 500030,
          accreditationNumber: 'A26EX0500030001PL',
          registrationNumber: 'R26EX0500030001PL',
          accreditationYear: 2026,
          wasteProcessingType: 'exporter',
          material: 'plastic',
          overseasSites: []
        },
        accreditationStartDate: '2026-01-01'
      })

      const $ = await detailPage(
        anApprovedItem(),
        `${DETAIL_URL}/accreditation-summary`
      )

      expect(getAccreditationSummary).toHaveBeenCalledWith(
        expect.objectContaining({ workItemId: ID })
      )
      expect(
        $('[data-testid="accreditation-summary-unavailable"]')
      ).toHaveLength(0)
      expect(
        squash($('[data-testid="acc-summary-row-accreditation-number"]').text())
      ).toContain('A26EX0500030001PL')
    })

    test('the Application summary adds the accreditation answers and BES evidence', async () => {
      const $ = await detailPage(anApprovedItem())

      const value = (key) =>
        squash($(`[data-testid="requested-details-${key}"]`).text())
      expect(value('site-name')).toBe('Lisbon Plastics')
      expect(value('basel-codes')).toBe('B3011, B3020')
      expect(value('repatriated-loads')).toBe('Returned to the UK.')
      expect(value('conditions-of-export')).toBe('No')
      expect(value('bes-evidence')).toContain('bes.pdf')
    })

    test('an answer it does not have shows the dash', async () => {
      const item = anApprovedItem()
      delete item.payload.site.conditionsOfExport
      item.payload.site.besEvidence = { files: [] }
      const $ = await detailPage(item)

      expect(
        squash(
          $('[data-testid="requested-details-conditions-of-export"]').text()
        )
      ).toBe(NO_VALUE)
      expect(
        $('[data-testid="requested-details-documents-none"]')
      ).toHaveLength(1)
    })

    // Task 012: the interim sites it adds, as cards with no site number until
    // the grant numbers them.
    test('the Application summary shows its interim sites with Site number "-"', async () => {
      const item = anApprovedItem()
      item.payload.site.interimSiteChanges = [
        {
          changeId: 'c1',
          action: 'add',
          interimSiteId: null,
          proposed: {
            siteName: 'Vigo Depot',
            addressLine1: '1 Calle Mayor',
            townOrCity: 'Vigo',
            country: 'Spain',
            contactName: 'Luis Perez',
            contactEmail: 'luis@example.com',
            contactPhone: '0123456789',
            operationCodes: ['R3', 'R13']
          }
        }
      ]
      const $ = await detailPage(item)

      expect(squash($('[data-testid="interim-sites-heading"]').text())).toBe(
        'Interim sites (1)'
      )
      const card = $('[data-testid="interim-site"]')
      expect(card).toHaveLength(1)
      expect(
        squash(card.find('[data-testid="interim-site-name"]').text())
      ).toBe('Vigo Depot')
      expect(
        squash(card.find('[data-testid="interim-site-site-number"]').text())
      ).toBe(NO_VALUE)
      expect(
        squash(card.find('[data-testid="interim-site-contact-name"]').text())
      ).toBe('Luis Perez')
    })

    test('with no interim sites, or as a New registered ORS, there is no interim section', async () => {
      const approved = await detailPage(anApprovedItem())
      expect(approved('[data-testid="interim-sites"]')).toHaveLength(0)

      const registered = await detailPage()
      expect(registered('[data-testid="interim-sites"]')).toHaveLength(0)
    })

    test('a New registered ORS has no accreditation answers', async () => {
      const $ = await detailPage()

      expect($('[data-testid="requested-details-basel-codes"]')).toHaveLength(0)
      expect($('[data-testid="requested-details-bes-evidence"]')).toHaveLength(
        0
      )
    })

    test('Duly make shows its charge and payment reference and asks for the payment date', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: anApprovedItem() })
      getDulyMakeDetails.mockResolvedValue({
        ok: true,
        details: {
          workItemId: ID,
          chargePence: 32800,
          takesPaymentDate: true,
          relatedWorkItems: [
            {
              id: ID,
              typeId: 'add-new-overseas-site',
              stateId: 'submitted',
              applicationReference: 'IYC-ORS-2026-00016',
              siteName: 'Lisbon Plastics',
              orsId: '016',
              selected: true,
              chargePence: 32800
            },
            {
              id: SIBLING_ID,
              typeId: 'add-new-overseas-site',
              stateId: 'submitted',
              applicationReference: 'IYC-ORS-2026-00017',
              siteName: 'Porto Polymers',
              orsId: '017',
              selected: false,
              chargePence: 0
            }
          ]
        }
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: DULY_MAKE_URL
      })

      expect(statusCode).toBe(statusCodes.ok)
      const $ = cheerio.load(result)
      expect(
        squash($('[data-testid="duly-making-charge-amount"]').text())
      ).toBe('£328.00')
      expect(
        squash($('[data-testid="duly-making-payment-reference"]').text())
      ).toBe('PR/PK/EXP/500030')
      expect(
        $('[data-testid="duly-making-payment-date"]').length
      ).toBeGreaterThan(0)
      expect(
        $('[data-testid="duly-making-related-type"]')
          .map((_, el) => squash($(el).text()))
          .get()
      ).toEqual(['New approved ORS', 'New registered ORS'])
      expect(
        $('[data-testid="duly-making-related-charge"]')
          .map((_, el) => squash($(el).text()))
          .get()
      ).toEqual(['£328.00', '-'])
    })

    // RA-667 task 011: approving it is approving it onto the accreditation, so
    // the regulator enters the Valid from date, as for an add-ORS.
    describe('determination', () => {
      const anApprovedItemIn = (stateId, payload = {}) => {
        const item = anApprovedItem()
        item.stateId = stateId
        item.assignedToId = 'test-standard-id'
        item.assignedToName = 'Test Standard User'
        Object.assign(item.payload, payload)
        return item
      }

      test('the Make determination page asks for the Valid from date', async () => {
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anApprovedItemIn('duly-made')
        })

        const { result, statusCode } = await server.inject({
          method: 'GET',
          url: DECISION_URL
        })

        expect(statusCode).toBe(statusCodes.ok)
        const $ = cheerio.load(result)
        const group = $('[data-testid="log-decision-effective-date-group"]')
        expect(group).toHaveLength(1)
        expect(squash(group.text())).toContain('Valid from date')
      })

      test('an approval without a Valid from date is refused in place', async () => {
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anApprovedItemIn('assessment-started')
        })

        const { result, statusCode } = await postForm(
          DECISION_URL,
          'decision=approved'
        )

        expect(statusCode).toBe(statusCodes.badRequest)
        const $ = cheerio.load(result)
        expect(
          squash($('[data-testid="effective-date-error"]').text())
        ).toContain('Enter the valid from date')
        expect(recordWorkItemDecision).not.toHaveBeenCalled()
      })

      test('an approval sends the entered Valid from date', async () => {
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anApprovedItemIn('assessment-started')
        })
        recordWorkItemDecision.mockResolvedValue({
          ok: true,
          workItem: anApprovedItemIn('approved-pending-contact')
        })

        const { statusCode } = await postForm(
          DECISION_URL,
          'decision=approved&effective-date-day=2&effective-date-month=3&effective-date-year=2026'
        )

        expect(statusCode).toBe(statusCodes.redirect)
        expect(recordWorkItemDecision.mock.calls[0][0]).toMatchObject({
          workItemId: ID,
          outcome: 'approved',
          effectiveDate: '2026-03-02'
        })
      })

      test('a refusal takes no Valid from date', async () => {
        getWorkItem.mockResolvedValue({
          ok: true,
          workItem: anApprovedItemIn('assessment-started')
        })
        recordWorkItemDecision.mockResolvedValue({
          ok: true,
          workItem: anApprovedItemIn('rejected-pending-contact')
        })

        const { statusCode } = await postForm(DECISION_URL, 'decision=rejected')

        expect(statusCode).toBe(statusCodes.redirect)
        expect(
          recordWorkItemDecision.mock.calls[0][0].effectiveDate ?? null
        ).toBeNull()
      })

      // po9.31: the operator backend refuses to grant a New approved ORS on an
      // accreditation no longer Approved, so approval is blocked up front,
      // read live through the Accreditation summary's read (a 404 is "no
      // Approved accreditation"). Refusal stays available.
      describe('when the accreditation is no longer Approved (po9.31)', () => {
        const BLOCKED_TEXT =
          "You can't approve this application because the operator's accreditation is no longer approved. You can still refuse it."

        beforeEach(() => {
          getAccreditationSummary.mockResolvedValue({ ok: false, status: 404 })
        })

        afterEach(() => {
          getAccreditationSummary.mockReset()
        })

        test('the Make determination page says why and offers only Refused', async () => {
          getWorkItem.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn('assessment-started')
          })

          const { result, statusCode } = await server.inject({
            method: 'GET',
            url: DECISION_URL
          })

          expect(statusCode).toBe(statusCodes.ok)
          expect(getAccreditationSummary).toHaveBeenCalledWith(
            expect.objectContaining({ workItemId: ID })
          )
          const $ = cheerio.load(result)
          expect(
            squash($('[data-testid="log-decision-approval-blocked"]').text())
          ).toContain(BLOCKED_TEXT)
          expect($('[data-testid="decision-approved"]')).toHaveLength(0)
          expect($('[data-testid="decision-refused"]')).toHaveLength(1)
          expect(
            $('[data-testid="log-decision-effective-date-group"]')
          ).toHaveLength(0)
        })

        test('an approval is refused in place and never sent', async () => {
          getWorkItem.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn('assessment-started')
          })

          const { result, statusCode } = await postForm(
            DECISION_URL,
            'decision=approved&effective-date-day=2&effective-date-month=3&effective-date-year=2026'
          )

          expect(statusCode).toBe(statusCodes.badRequest)
          const $ = cheerio.load(result)
          expect(
            squash($('[data-testid="log-decision-error-summary"]').text())
          ).toContain(BLOCKED_TEXT)
          expect($('[data-testid="decision-approved"]')).toHaveLength(0)
          expect(recordWorkItemDecision).not.toHaveBeenCalled()
        })

        test('a refusal is still recorded', async () => {
          getWorkItem.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn('assessment-started')
          })
          recordWorkItemDecision.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn('rejected-pending-contact')
          })

          const { statusCode } = await postForm(
            DECISION_URL,
            'decision=rejected'
          )

          expect(statusCode).toBe(statusCodes.redirect)
          expect(recordWorkItemDecision.mock.calls[0][0]).toMatchObject({
            outcome: 'rejected'
          })
        })

        // The read failing is not the accreditation being withdrawn: approval
        // stays open, and the operator backend still refuses a stale grant.
        test('an unavailable read does not block approval', async () => {
          getAccreditationSummary.mockResolvedValue({
            ok: false,
            status: 503,
            error: 'down'
          })
          getWorkItem.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn('assessment-started')
          })

          const { result } = await server.inject({
            method: 'GET',
            url: DECISION_URL
          })

          const $ = cheerio.load(result)
          expect(
            $('[data-testid="log-decision-approval-blocked"]')
          ).toHaveLength(0)
          expect($('[data-testid="decision-approved"]')).toHaveLength(1)
        })
      })

      test('an approval awaiting contact offers Change valid from date', async () => {
        const $ = await detailPage(
          anApprovedItemIn('approved-pending-contact', {
            effectiveDate: '2026-03-02'
          })
        )

        expect($('[data-testid="change-valid-from-link"]')).toHaveLength(1)
      })

      // RA-667 review (po9.22): its grant adds it to the accreditation too.
      test.each([
        [
          'approved-pending-contact',
          'approved',
          'The applicant has been contacted and the overseas reprocessing site has been added to their registration and accreditation.'
        ],
        [
          'rejected-pending-contact',
          'rejected',
          'The applicant has been contacted and the overseas reprocessing site has not been added to their registration or accreditation.'
        ]
      ])(
        'confirming contact on a %s New approved ORS names the accreditation too',
        async (stateId, closedStateId, text) => {
          getWorkItem.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn(stateId)
          })
          confirmWorkItemApplicantContact.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn(closedStateId)
          })

          const posted = await postForm(CONFIRM_URL, 'applicantContacted=yes')

          expect(confirmWorkItemApplicantContact).toHaveBeenCalledTimes(1)
          getWorkItem.mockResolvedValue({
            ok: true,
            workItem: anApprovedItemIn(closedStateId)
          })
          const $ = await followRedirect(posted)
          expect(
            squash($('[data-testid="work-item-flash-banner"]').text())
          ).toContain(text)
        }
      )
    })
  })

  // RA-667 task 013: both new ORS types are queried as an add-ORS is (RA-698):
  // Query before and after duly making, the reason-only query, the operator's
  // response and Continue review.
  describe('querying a new ORS (RA-667)', () => {
    const QUERY_URL = `/work-items/${ID}/query`
    const CONTINUE_URL = `/work-items/add-new-overseas-site/${ID}/continue-review`

    function anItem({ approved = false, stateId = 'submitted', ...rest } = {}) {
      const item = aNewOrsItem({
        stateId,
        assignedToName: 'Test Standard User'
      })
      item.assignedToId = 'test-standard-id'
      Object.assign(item, rest)
      if (approved) {
        item.payload.accreditationReference = 'A26EX0500030001PL'
        item.payload.chargePence = 32800
        Object.assign(item.payload.site, {
          selected: true,
          country: 'India',
          code1: 'B3011',
          chargePence: 32800,
          besEvidence: { files: [] }
        })
      }
      return item
    }

    test.each([
      [false, 'submitted'],
      [false, 'duly-made'],
      [true, 'submitted'],
      [true, 'assessment-started']
    ])(
      'offers Query (approved: %s) in a %s application',
      async (approved, stateId) => {
        const $ = await detailPage(anItem({ approved, stateId }))

        const link = $('[data-testid="action-query"]')
        expect(squash(link.text())).toBe('Query')
        expect(link.attr('href')).toBe(QUERY_URL)
      }
    )

    test.each(['queried', 'updated', 'approved'])(
      'does not offer Query in a %s application',
      async (stateId) => {
        const $ = await detailPage(anItem({ stateId }))

        expect($('[data-testid="action-query"]')).toHaveLength(0)
      }
    )

    test('the query form names the ORS and asks for a reason alone', async () => {
      getWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItem({ approved: true })
      })

      const { result, statusCode } = await server.inject({
        method: 'GET',
        url: QUERY_URL
      })
      const $ = cheerio.load(result)

      expect(statusCode).toBe(statusCodes.ok)
      expect(squash($('[data-testid="query-ors-name"]').text())).toBe(
        'Lisbon Plastics'
      )
      expect(squash($('[data-testid="query-scope"]').text())).toBe(
        'Overseas reprocessing site and BES evidence'
      )
      expect($('input[name="sections"]')).toHaveLength(0)
    })

    test('a New registered ORS query has no BES part', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: anItem() })

      const { result } = await server.inject({ method: 'GET', url: QUERY_URL })
      const $ = cheerio.load(result)

      expect(squash($('[data-testid="query-scope"]').text())).toBe(
        'Overseas reprocessing site'
      )
      expect(squash($('[data-testid="query-lead"]').text())).not.toContain(
        'BES'
      )
    })

    test('posts the reason alone to the backend', async () => {
      getWorkItem.mockResolvedValue({ ok: true, workItem: anItem() })
      raiseWorkItemQuery.mockResolvedValue({ ok: true, workItem: anItem() })

      const { statusCode, headers } = await postForm(
        QUERY_URL,
        new URLSearchParams({ reason: 'Check the address' }).toString()
      )

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(DETAIL_URL)
      const [args] = raiseWorkItemQuery.mock.calls[0]
      expect(args).toMatchObject({
        workItemId: ID,
        typeId: 'add-new-overseas-site',
        reason: 'Check the address'
      })
      expect(args.sections).toBeUndefined()
    })

    test('an answered query offers Continue review and shows the operator response', async () => {
      const item = anItem({
        approved: true,
        stateId: 'updated',
        originStateId: 'assessment-started'
      })
      item.payload.latestQueryResponse = {
        submittedAt: '2026-12-03T10:00:00Z',
        responderContactDetails: { fullName: 'Ada Operator', role: 'Director' },
        siteChanges: { siteName: { from: 'Old name', to: 'Lisbon Plastics' } },
        interimSiteChanges: [],
        besEvidenceFiles: [
          { fileId: 'file-2', filename: 'new-bes.pdf', s3Key: 'bes/file-2.pdf' }
        ]
      }

      const $ = await detailPage(item)

      const form = $(
        '[data-testid="add-overseas-site-continue-review-cta"] form'
      )
      expect(form.attr('action')).toBe(CONTINUE_URL)
      expect(
        squash($('[data-testid="operator-response-heading"]').text())
      ).toBe('Operator response to query')
      expect(
        squash($('[data-testid="operator-response-new-siteName"]').text())
      ).toBe('Lisbon Plastics')
      expect(
        squash($('[data-testid="operator-response-bes-files"]').text())
      ).toContain('new-bes.pdf')
    })

    // RA-667 task 014: a New registered ORS answered after duly making.
    test('an answered New registered ORS query offers Continue review and shows the response with no BES part', async () => {
      const item = anItem({
        stateId: 'updated',
        originStateId: 'duly-made'
      })
      item.payload.latestQueryResponse = {
        submittedAt: '2026-12-03T10:00:00Z',
        responderContactDetails: { fullName: 'Ada Operator', role: 'Director' },
        siteChanges: { siteName: { from: 'Old name', to: 'Lisbon Plastics' } },
        interimSiteChanges: [],
        besEvidenceFiles: []
      }

      const $ = await detailPage(item)

      expect(
        $('[data-testid="add-overseas-site-continue-review-cta"] form').attr(
          'action'
        )
      ).toBe(CONTINUE_URL)
      expect(
        squash($('[data-testid="operator-response-new-siteName"]').text())
      ).toBe('Lisbon Plastics')
      expect($('[data-testid="operator-response-bes-files"]')).toHaveLength(0)
    })

    test('an item answered before it was duly made offers no Continue review', async () => {
      const $ = await detailPage(
        anItem({ stateId: 'updated', originStateId: 'submitted' })
      )

      expect(
        $('[data-testid="add-overseas-site-continue-review-cta"]')
      ).toHaveLength(0)
    })

    test('Continue review posts to the backend and returns to the case', async () => {
      continueReviewWorkItem.mockResolvedValue({
        ok: true,
        workItem: anItem({ stateId: 'assessment-in-progress' })
      })

      const { statusCode, headers } = await postForm(CONTINUE_URL, '')

      expect(statusCode).toBe(statusCodes.redirect)
      expect(headers.location).toBe(DETAIL_URL)
      expect(continueReviewWorkItem).toHaveBeenCalledWith(
        expect.objectContaining({ workItemId: ID })
      )
    })
  })
})
