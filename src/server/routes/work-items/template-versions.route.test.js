/**
 * RA-884 B1. management-be stamps each new work item with its type's current
 * template version, and the detail page picks its template by that stamp: an
 * unregistered version falls back to the generic detail page, which has no
 * `data-state-id` and no Duly make / Make Determination CTA. These pin each
 * Standard-workflow type's detail page at management-be's RA-884 versions.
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
    getAccreditationSummary: vi.fn(),
    getWorkItems: vi.fn(),
    getRelatedWorkItems: vi.fn()
  })
)

const { getWorkItem } =
  await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '88400001-0000-4000-8000-000000000001'

function aSite() {
  return {
    siteId: 902501,
    orsId: '007',
    siteName: 'Denmark PR',
    addressLine1: 'Ejbyvvej 12',
    townOrCity: 'Copenhagen',
    country: 'Denmark',
    contactName: 'John Smith',
    operationCodes: ['R5'],
    interimSites: []
  }
}

// management-be's `TemplateVersion` for each type as of RA-884. Not
// upgrade-tonnage-band (v2): it is never queried (its module test pins v2).
const CURRENT_VERSIONS = [
  ['re-accreditation', 'v20'],
  ['add-overseas-site', 'v4'],
  ['update-overseas-site', 'v3'],
  ['add-new-overseas-site', 'v2'],
  ['withdraw-overseas-site', 'v2']
]

function aQueriedItem(typeId, templateVersion, originStateId) {
  return {
    id: ID,
    typeId,
    stateId: 'queried',
    originStateId,
    templateVersion,
    submittedAt: '2027-02-11T10:00:00Z',
    lastModifiedAt: '2027-02-11T10:00:00Z',
    assignedToId: 'test-standard-id',
    assignedToName: 'Test Standard User',
    payload: {
      organisationName: 'GreenLoop Recovery',
      operatorOrgNumber: 123001,
      registrationNumber: 'EPR-100999',
      material: 'Plastic',
      accreditationYear: 2026,
      applicationReference: 'IYC-2026-00884',
      submissionReference: 'SUB-2026-0884',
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

describe('RA-884 B1: detail page at management-be current template versions', () => {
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

  async function detailPage(workItem) {
    getWorkItem.mockResolvedValue({ ok: true, workItem })
    const { result, statusCode } = await server.inject({
      method: 'GET',
      url: `/work-items/${ID}`
    })
    expect(statusCode).toBe(statusCodes.ok)
    return cheerio.load(result)
  }

  test.each(CURRENT_VERSIONS)(
    'a queried %s item at %s queried before duly making offers Duly make',
    async (typeId, templateVersion) => {
      const $ = await detailPage(
        aQueriedItem(typeId, templateVersion, 'submitted')
      )

      expect($('[data-state-id="queried"]')).toHaveLength(1)
      expect($('[data-testid="actions-panel"]')).toHaveLength(1)
      expect($('[data-testid="duly-make-cta"]').attr('href')).toBe(
        `/work-items/${typeId}/${ID}/duly-make`
      )
      expect($('[data-testid="log-decision-cta"]')).toHaveLength(0)
    }
  )

  test.each(CURRENT_VERSIONS)(
    'a queried %s item at %s queried after duly making offers Make Determination',
    async (typeId, templateVersion) => {
      const $ = await detailPage(
        aQueriedItem(typeId, templateVersion, 'duly-made')
      )

      expect($('[data-state-id="queried"]')).toHaveLength(1)
      expect($('[data-testid="log-decision-cta"]').attr('href')).toBe(
        `/work-items/${typeId}/${ID}/decision`
      )
      expect($('[data-testid="duly-make-cta"]')).toHaveLength(0)
    }
  )
})
