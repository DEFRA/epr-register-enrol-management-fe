/**
 * RA-948 AC2. The plain line of text at the top of the right-hand boxes,
 * above their buttons: one shared change for every in-year change type and
 * re-accreditation, chosen by the same state that picks the buttons.
 *
 * Route-level: the real server, the real module declarations and templates,
 * only the backend API mocked, so this asserts what a regulator reads.
 */
import { vi } from 'vitest'
import * as cheerio from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { TEST_STANDARD_USER } from '#/server/common/helpers/auth/stub-auth-plugin.js'

vi.mock('#/server/common/helpers/backend-api/backend-api.js', () => ({
  getReAccreditationPriorYear: vi.fn(),
  getBackendHealth: vi.fn(),
  getWorkItem: vi.fn(),
  getWorkItems: vi.fn(),
  getAccreditationSummary: vi.fn(),
  assignWorkItem: vi.fn(),
  unassignWorkItem: vi.fn(),
  applyWorkItemAction: vi.fn(),
  addWorkItemNote: vi.fn(),
  recordWorkItemDecision: vi.fn(),
  continueReviewReAccreditation: vi.fn(),
  dulyMakeWorkItem: vi.fn(),
  extendWorkItemSla: vi.fn(),
  raiseWorkItemQuery: vi.fn(),
  updateRecyclingOperations: vi.fn(),
  createWorkItem: vi.fn()
}))

const { getWorkItem } =
  await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '94800002-0000-4000-8000-000000000948'

const ASSIGN_HINT = '[data-testid="assign-panel-hint"]'
const ACTIONS_HINT = '[data-testid="actions-panel-hint"]'

// Every type on the shared detail layout, with the template version its
// fixture renders and the payload fields its summary reads.
const TYPES = [
  {
    typeId: 'add-overseas-site',
    templateVersion: 'v2',
    hasContinueReview: true
  },
  {
    typeId: 'add-new-overseas-site',
    templateVersion: 'v1',
    hasContinueReview: true
  },
  {
    typeId: 'update-overseas-site',
    templateVersion: 'v2',
    hasContinueReview: true
  },
  {
    typeId: 'withdraw-overseas-site',
    templateVersion: 'v1',
    hasContinueReview: false
  },
  {
    typeId: 'upgrade-tonnage-band',
    templateVersion: 'v1',
    hasContinueReview: false
  },
  {
    typeId: 're-accreditation',
    templateVersion: 'v18',
    hasContinueReview: true
  }
]

function aSite() {
  return {
    siteId: 'site-1',
    orsId: '007',
    selected: true,
    siteName: 'Denmark PR',
    addressLine1: 'Ejbyvvej 12',
    townOrCity: 'Copenhagen',
    country: 'Denmark',
    contactName: 'John Smith',
    contactEmail: 'john.smith@denmarkpr.com',
    contactPhone: '+23 2489 2862',
    operationCodes: ['R5'],
    chargePence: 0
  }
}

function anItem({
  typeId,
  templateVersion,
  stateId = 'submitted',
  originStateId,
  assignedToId = null,
  assignedToName = null
}) {
  return {
    id: ID,
    typeId,
    stateId,
    ...(originStateId ? { originStateId } : {}),
    templateVersion,
    submittedAt: '2027-02-11T10:00:00Z',
    lastModifiedAt: '2027-02-11T10:00:00Z',
    assignedToId,
    assignedToName,
    payload: {
      operatorRequestId: `request-1:${typeId}`,
      changeType: typeId,
      organisationName: 'GreenLoop Recovery',
      operatorOrgNumber: 123001,
      registrationReference: 'R26EX0500030001PL',
      registrationNumber: 'EPR-100999',
      accreditationReference: 'ACC-REP-PL-0007',
      material: 'Plastic',
      accreditationYear: 2026,
      applicationReference: 'IYC-ORS-2026-00048',
      submissionReference: 'SUB-2026-0048',
      submissionSize: 1,
      chargePence: 0,
      submittedBy: { fullName: 'Sam Operator' },
      site: aSite(),
      tonnageBand: { fromBand: 'UpTo500', toBand: 'UpTo5000' }
    },
    availableActions: []
  }
}

const assignedToCaller = {
  assignedToId: TEST_STANDARD_USER.id,
  assignedToName: TEST_STANDARD_USER.name
}

function squash(text) {
  return text.replace(/\s+/g, ' ').trim()
}

let server

async function renderDetail(workItem) {
  getWorkItem.mockResolvedValue({ ok: true, workItem })
  const { statusCode, result } = await server.inject({
    method: 'GET',
    url: `/work-items/${ID}`
  })
  expect(statusCode).toBe(statusCodes.ok)
  return cheerio.load(result)
}

describe('RA-948 AC2: text above the action buttons', () => {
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

  describe.each(TYPES)('$typeId', (type) => {
    test('not assigned: "Start or assign the application" leads the Assign box, above its button', async () => {
      const $ = await renderDetail(anItem(type))

      const panel = $('[data-testid="case-assignment-panel"]')
      const hint = panel.find(ASSIGN_HINT)
      expect(hint.length).toBe(1)
      expect(squash(hint.text())).toBe('Start or assign the application')
      expect(hint.hasClass('govuk-body')).toBe(true)
      // The first thing in the box, before the button.
      expect(panel.children().first().is(ASSIGN_HINT)).toBe(true)
      expect(
        squash(panel.find('[data-testid="self-assign-submit"]').text())
      ).toBe('Assign to yourself and start')
    })

    test.each([
      ['you', assignedToCaller, 'Assigned to you'],
      [
        'a colleague',
        { assignedToId: 'officer-2', assignedToName: 'Pat Colleague' },
        'Assigned to Pat Colleague'
      ]
    ])(
      'assigned to %s: no line, the "Assigned to" line leads unchanged',
      async (_who, assignee, assignedText) => {
        const $ = await renderDetail(anItem({ ...type, ...assignee }))

        const panel = $('[data-testid="case-assignment-panel"]')
        expect(panel.find(ASSIGN_HINT).length).toBe(0)
        expect(
          squash(panel.find('[data-testid="assignment-current"]').text())
        ).toBe(assignedText)
      }
    )

    test('assigned, not yet duly made: "Duly make or query" leads the actions box, above Duly make', async () => {
      const $ = await renderDetail(anItem({ ...type, ...assignedToCaller }))

      const panel = $('[data-testid="actions-panel"]')
      const hint = panel.find(ACTIONS_HINT)
      expect(hint.length).toBe(1)
      expect(squash(hint.text())).toBe('Duly make or query')
      expect(hint.hasClass('govuk-body')).toBe(true)
      expect(panel.children().first().is(ACTIONS_HINT)).toBe(true)
      expect(panel.find('[data-testid="duly-make-cta"]').length).toBe(1)
    })

    test.each(['duly-made', 'assessment-in-progress'])(
      'duly made (%s): "Make determination or query" leads the actions box, above Make Determination',
      async (stateId) => {
        const $ = await renderDetail(
          anItem({ ...type, stateId, ...assignedToCaller })
        )

        const panel = $('[data-testid="actions-panel"]')
        const hint = panel.find(ACTIONS_HINT)
        expect(hint.length).toBe(1)
        expect(squash(hint.text())).toBe('Make determination or query')
        expect(panel.children().first().is(ACTIONS_HINT)).toBe(true)
        expect(panel.find('[data-testid="log-decision-cta"]').length).toBe(1)
      }
    )

    test.each(['approved-pending-contact', 'rejected-pending-contact'])(
      'awaiting contact (%s): "Further action needed" leads the actions box, above Confirm applicant contact',
      async (stateId) => {
        const $ = await renderDetail(
          anItem({ ...type, stateId, ...assignedToCaller })
        )

        const panel = $('[data-testid="actions-panel"]')
        const hint = panel.find(ACTIONS_HINT)
        expect(hint.length).toBe(1)
        expect(squash(hint.text())).toBe('Further action needed')
        expect(hint.hasClass('govuk-body')).toBe(true)
        expect(panel.children().first().is(ACTIONS_HINT)).toBe(true)
        expect(
          squash(
            panel.find('[data-testid="confirm-applicant-contact-cta"]').text()
          )
        ).toBe('Confirm applicant contact')
      }
    )

    test('closed: the Outcome box is unchanged, with no line', async () => {
      const $ = await renderDetail(
        anItem({ ...type, stateId: 'approved', ...assignedToCaller })
      )

      const panel = $('[data-testid="actions-panel"]')
      expect(panel.find(ACTIONS_HINT).length).toBe(0)
      expect(panel.find('h2').first().text().trim()).toBe('Outcome')
      expect(
        panel.find('[data-testid="standard-lifecycle-readonly-actions"]').length
      ).toBe(1)
      expect($(ASSIGN_HINT).length).toBe(0)
    })
  })

  test('re-accreditation with no lifecycle step to offer: no line, the "No actions" fallback is unchanged', async () => {
    const $ = await renderDetail(
      anItem({
        typeId: 're-accreditation',
        templateVersion: 'v18',
        stateId: 'queried',
        originStateId: 'unknown-origin',
        ...assignedToCaller
      })
    )

    const panel = $('[data-testid="actions-panel"]')
    expect(panel.find(ACTIONS_HINT).length).toBe(0)
    expect(
      squash(panel.find('[data-testid="work-item-no-actions"]').text())
    ).toBe('No actions are currently available for this work item.')
  })

  // "Continue review" is offered in `updated` once a duly made case's query
  // is answered: the duly made state, so it takes that state's line.
  describe.each(TYPES.filter((type) => type.hasContinueReview))(
    '$typeId',
    (type) => {
      test('query answered after duly making: "Make determination or query" leads the actions box, above Continue review', async () => {
        const $ = await renderDetail(
          anItem({
            ...type,
            stateId: 'updated',
            originStateId: 'assessment-in-progress',
            ...assignedToCaller
          })
        )

        const panel = $('[data-testid="actions-panel"]')
        const hint = panel.find(ACTIONS_HINT)
        expect(hint.length).toBe(1)
        expect(squash(hint.text())).toBe('Make determination or query')
        expect(panel.children().first().is(ACTIONS_HINT)).toBe(true)
        expect(
          panel.find('[data-testid="action-continue-review"]').length
        ).toBe(1)
      })
    }
  )
})
