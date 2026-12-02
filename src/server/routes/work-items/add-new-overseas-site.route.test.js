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

vi.mock(
  '#/server/common/helpers/backend-api/backend-api.js',
  async (importOriginal) => ({
    ...(await importOriginal()),
    getWorkItem: vi.fn(),
    getWorkItems: vi.fn(),
    getRelatedWorkItems: vi.fn()
  })
)

const { getWorkItem, getWorkItems } =
  await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '65900001-0000-4000-8000-000000000001'
const squash = (text) => text.replace(/\s+/g, ' ').trim()

/** A new ORS as the operator backend sends it (RA-659 task 005). */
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
        country: 'Portugal',
        coordinates: '38.7223, -9.1393',
        contactName: 'Ana Silva',
        contactEmail: 'ana@example.com',
        operationCodes: ['R3'],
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
      'Request type: New registered ORS'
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
})
