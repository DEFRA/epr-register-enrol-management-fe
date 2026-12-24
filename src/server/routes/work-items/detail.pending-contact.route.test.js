/**
 * RA-527 (task 003). The detail page of a re-accreditation approved at step 1
 * of the two-step determination (`approved-pending-contact`): the regulator
 * has approved and the accreditation number is minted, but the applicant has
 * not been contacted yet, so nothing is applied.
 *
 * Route-level: the real server, the real re-accreditation declaration and
 * template, only the backend API mocked, so this asserts what a regulator
 * actually reads and can click.
 */
import { vi } from 'vitest'
import * as cheerio from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { TEST_STANDARD_USER } from '#/server/common/helpers/auth/stub-auth-plugin.js'
import { approvalSection } from '#/test-helpers/approval-summary.js'

vi.mock('#/server/common/helpers/backend-api/backend-api.js', () => ({
  getReAccreditationPriorYear: vi.fn(),
  getBackendHealth: vi.fn(),
  getWorkItem: vi.fn(),
  getWorkItems: vi.fn(),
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

const ID = '52700003-0000-4000-8000-000000000527'
const DETAIL_URL = `/work-items/${ID}`
const ACCREDITATION_ID = 'A26ER5000270036WO'

function aPendingContactItem(overrides = {}) {
  return {
    id: ID,
    typeId: 're-accreditation',
    stateId: 'approved-pending-contact',
    templateVersion: 'v17',
    submittedAt: '2026-09-01T10:00:00Z',
    lastModifiedAt: '2026-10-20T10:00:00Z',
    assignedToId: TEST_STANDARD_USER.id,
    assignedToName: TEST_STANDARD_USER.name,
    // RA-527 task 007: step 1 stamps only the accreditation ID.
    payload: {
      applicationReference: 'RA-000000527',
      accreditationId: ACCREDITATION_ID
    },
    // management-be projects nothing from this state: no query, withdraw,
    // due-date change or re-determination.
    availableActions: [],
    ...overrides
  }
}

function squash(text) {
  return text.replace(/\s+/g, ' ').trim()
}

let server

async function renderDetail({
  workItem = aPendingContactItem(),
  headers
} = {}) {
  getWorkItem.mockResolvedValue({ ok: true, workItem })
  const { statusCode, result } = await server.inject({
    method: 'GET',
    url: DETAIL_URL,
    headers
  })
  expect(statusCode).toBe(statusCodes.ok)
  return cheerio.load(result)
}

describe('RA-527: detail page while an approval is pending applicant contact', () => {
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

  test('the status tag reads "Approved" in green, like Granted', async () => {
    const $ = await renderDetail()

    const tag = $('[data-testid="work-item-state-tag"]')
    expect(squash(tag.text())).toBe('Approved')
    expect(tag.hasClass('govuk-tag--green')).toBe(true)
  })

  test('shows the persistent "Application approved" banner with the accreditation ID', async () => {
    const $ = await renderDetail()

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    expect(banner.length).toBe(1)
    // Green success banner, not the red error treatment.
    expect(banner.hasClass('govuk-notification-banner--success')).toBe(true)
    expect(
      squash(banner.find('.govuk-notification-banner__title').text())
    ).toBe('Application approved')
    const body = squash(
      banner.find('.govuk-notification-banner__content').text()
    )
    expect(body).toContain(
      "Contact the applicant to tell them that their application has been approved and then confirm that you've contacted them."
    )
    expect(body).toContain(`Accreditation ID: ${ACCREDITATION_ID}`)
    // RA-932 section 4: the application reference follows the accreditation ID.
    expect(body).toContain(
      `Accreditation ID: ${ACCREDITATION_ID} Application reference: RA-000000527`
    )
    expect(
      squash(
        banner
          .find('[data-testid="standard-lifecycle-application-reference"]')
          .text()
      )
    ).toBe('Application reference: RA-000000527')
    expect(
      squash(
        banner
          .find(
            '[data-testid="standard-lifecycle-pending-contact-accreditation-id"]'
          )
          .text()
      )
    ).toBe(ACCREDITATION_ID)
  })

  test('RA-948: the banner links to the Confirm applicant contact page', async () => {
    const $ = await renderDetail()

    const link = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    ).find('[data-testid="standard-lifecycle-pending-contact-link"]')
    expect(link.attr('href')).toBe(
      `/work-items/re-accreditation/${ID}/confirm-contact`
    )
    expect(link.hasClass('govuk-link')).toBe(true)
    expect(link.text()).toBe("confirm that you've contacted them")
  })

  test('RA-948: the banner sentence has its own test id, without the reference lines', async () => {
    const $ = await renderDetail()

    const sentence = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    ).find('[data-testid="standard-lifecycle-pending-contact-sentence"]')
    expect(sentence.hasClass('govuk-notification-banner__heading')).toBe(true)
    expect(squash(sentence.text())).toBe(
      "Contact the applicant to tell them that their application has been approved and then confirm that you've contacted them."
    )
  })

  test('RA-948: the reference lines sit closer together, the last keeping its gap', async () => {
    const item = aPendingContactItem()
    item.payload.submissionReference = 'SUB-2026-0527'
    const $ = await renderDetail({ workItem: item })

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    const accreditationId = banner
      .find(
        '[data-testid="standard-lifecycle-pending-contact-accreditation-id"]'
      )
      .parent()
    const applicationReference = banner.find(
      '[data-testid="standard-lifecycle-application-reference"]'
    )
    const submissionReference = banner.find(
      '[data-testid="standard-lifecycle-submission-reference"]'
    )
    expect(accreditationId.hasClass('govuk-!-margin-bottom-1')).toBe(true)
    expect(applicationReference.hasClass('govuk-!-margin-bottom-1')).toBe(true)
    expect(submissionReference.hasClass('govuk-!-margin-bottom-1')).toBe(false)
  })

  test('RA-948: without a submission reference the application reference is last and keeps its gap', async () => {
    const $ = await renderDetail()

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    expect(
      banner
        .find(
          '[data-testid="standard-lifecycle-pending-contact-accreditation-id"]'
        )
        .parent()
        .hasClass('govuk-!-margin-bottom-1')
    ).toBe(true)
    expect(
      banner
        .find('[data-testid="standard-lifecycle-application-reference"]')
        .hasClass('govuk-!-margin-bottom-1')
    ).toBe(false)
  })

  test('RA-936: the banner shows the submission reference after the application reference', async () => {
    const item = aPendingContactItem()
    item.payload.submissionReference = 'SUB-2026-0527'
    const $ = await renderDetail({ workItem: item })

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    expect(
      squash(banner.find('.govuk-notification-banner__content').text())
    ).toContain(
      'Application reference: RA-000000527 Submission reference: SUB-2026-0527'
    )
    const line = banner.find(
      '[data-testid="standard-lifecycle-submission-reference"]'
    )
    expect(squash(line.text())).toBe('Submission reference: SUB-2026-0527')
    expect(line.find('strong').text()).toBe('SUB-2026-0527')
  })

  test('RA-936: the banner has no submission reference line when the work item has none', async () => {
    const $ = await renderDetail()

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    expect(
      banner.find('[data-testid="standard-lifecycle-submission-reference"]')
    ).toHaveLength(0)
    expect(banner.text()).not.toContain('Submission reference')
  })

  test('the banner is persistent: it shows on every visit, not from a flash', async () => {
    await renderDetail()
    const $ = await renderDetail()

    expect(
      $('[data-testid="standard-lifecycle-pending-contact-banner"]').length
    ).toBe(1)
    expect($('[data-testid="work-item-flash-banner"]').length).toBe(0)
  })

  // RA-527 task 007: the start date and year are stamped at step 2, so only
  // the ID row shows until the approval is Granted.
  test('shows the accreditation ID row but no start date or year rows', async () => {
    const $ = await renderDetail()

    const metadata = $('[data-testid="re-accreditation-decision-metadata"]')
    expect(
      squash(
        metadata
          .find('[data-testid="re-accreditation-accreditation-id"]')
          .text()
      )
    ).toBe(ACCREDITATION_ID)
    const keys = metadata
      .find('.govuk-summary-list__key')
      .map((_, el) => squash($(el).text()))
      .get()
    expect(keys).toEqual(['Accreditation ID'])
    expect(
      $('[data-testid="re-accreditation-accreditation-start-date"]').length
    ).toBe(0)
    expect(
      $('[data-testid="re-accreditation-accreditation-year"]').length
    ).toBe(0)
    // The outcome is not applied yet, so nothing says it has been issued.
    expect($('[data-testid="re-accreditation-approval-panel"]').length).toBe(0)
  })

  test('hides a start date and year stamped at step 1 by an earlier build', async () => {
    const $ = await renderDetail({
      workItem: aPendingContactItem({
        payload: {
          applicationReference: 'RA-000000527',
          accreditationId: ACCREDITATION_ID,
          accreditationStartDate: '2026-10-20',
          accreditationYear: 2026
        }
      })
    })

    expect(
      $('[data-testid="re-accreditation-accreditation-start-date"]').length
    ).toBe(0)
    expect(
      $('[data-testid="re-accreditation-accreditation-year"]').length
    ).toBe(0)
    expect(
      squash($('[data-testid="re-accreditation-accreditation-id"]').text())
    ).toBe(ACCREDITATION_ID)
  })

  test('the assignment box offers only Reassign and Unassign', async () => {
    const $ = await renderDetail()

    const panel = $('[data-testid="case-assignment-panel"]')
    expect(
      squash(panel.find('[data-testid="assignment-current"]').text())
    ).toBe('Assigned to you')
    expect(panel.find('[data-testid="reassign-link"]').length).toBe(1)
    expect(panel.find('[data-testid="unassign-link"]').length).toBe(1)
    expect(panel.find('[data-testid="self-assign-submit"]').length).toBe(0)
    expect(panel.find('[data-testid="action-sla-extend"]').length).toBe(0)
    expect(panel.find('[data-testid="assignment-closed"]').length).toBe(0)
  })

  test('a colleague holding the item is not offered "Assign to yourself and start"', async () => {
    const $ = await renderDetail({
      workItem: aPendingContactItem({
        assignedToId: 'colleague-1',
        assignedToName: 'Colleague One'
      })
    })

    const panel = $('[data-testid="case-assignment-panel"]')
    expect(panel.find('[data-testid="self-assign-submit"]').length).toBe(0)
    expect(panel.find('[data-testid="reassign-link"]').length).toBe(1)
    expect(panel.find('[data-testid="unassign-link"]').length).toBe(1)
  })

  test('a separate box carries the primary "Confirm applicant contact" button', async () => {
    const $ = await renderDetail()

    const box = $('[data-testid="actions-panel"]')
    const button = box.find('[data-testid="confirm-applicant-contact-cta"]')
    expect(button.length).toBe(1)
    expect(squash(button.text())).toBe('Confirm applicant contact')
    expect(button.is('a')).toBe(true)
    expect(button.attr('href')).toBe(
      `/work-items/re-accreditation/${ID}/confirm-contact`
    )
    expect(button.hasClass('govuk-button')).toBe(true)
    expect(button.hasClass('govuk-button--secondary')).toBe(false)
    // It is the only thing in that box.
    expect(box.find('[data-testid="work-item-no-actions"]').length).toBe(0)
    expect(
      box.find('[data-testid="standard-lifecycle-readonly-actions"]').length
    ).toBe(0)
  })

  test('the Confirm button is disabled for a read-only user', async () => {
    const $ = await renderDetail({
      headers: { 'x-test-user-role': 'support-readonly' }
    })

    const button = $('[data-testid="confirm-applicant-contact-cta"]')
    expect(button.length).toBe(1)
    expect(button.is('a')).toBe(false)
    expect(button.attr('href')).toBeUndefined()
    expect(button.hasClass('app-action-link--disabled')).toBe(true)
  })

  test('hides Make determination, Query and the due-date link', async () => {
    const $ = await renderDetail({
      // Even if a stale backend projected them, none of these may render.
      workItem: aPendingContactItem({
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
    })

    expect($('[data-testid="log-decision-cta"]').length).toBe(0)
    expect($('[data-testid="action-query"]').length).toBe(0)
    expect($('[data-testid="action-sla-extend"]').length).toBe(0)
    expect($('[data-testid="duly-make-cta"]').length).toBe(0)
    expect($('[data-testid="action-continue-review"]').length).toBe(0)
  })

  test('nothing pending-contact renders on a Granted item', async () => {
    const $ = await renderDetail({
      workItem: aPendingContactItem({ stateId: 'approved' })
    })

    expect(
      $('[data-testid="standard-lifecycle-pending-contact-banner"]').length
    ).toBe(0)
    expect($('[data-testid="confirm-applicant-contact-cta"]').length).toBe(0)
    expect($('[data-testid="re-accreditation-approval-panel"]').length).toBe(1)
  })

  // RA-932 section 4: re-accreditation keeps its "Accreditation issued" panel and
  // gets no Application approval section, approved and dated as it may be.
  test('a Granted item shows no Application approval section', async () => {
    const $ = await renderDetail({
      workItem: aPendingContactItem({
        stateId: 'approved',
        payload: {
          applicationReference: 'RA-000000527',
          accreditationId: ACCREDITATION_ID,
          effectiveDate: '2026-10-01'
        },
        auditLog: [
          {
            action: 'determination-made',
            createdByName: 'Alice Caseworker',
            details: { outcome: 'approved', effectiveDate: '2026-10-01' }
          }
        ]
      })
    })

    expect($('[data-testid="re-accreditation-approval-panel"]').length).toBe(1)
    expect(approvalSection($)).toBeNull()
  })
})

/**
 * RA-527 (task 005). The same page after a refusal at step 1
 * (`rejected-pending-contact`): no accreditation number exists, so there are
 * no accreditation rows, but the banner, sidebar and Confirm button follow
 * the approval's pattern.
 */
describe('RA-527: detail page while a refusal is pending applicant contact', () => {
  function aRefusalItem(overrides = {}) {
    return aPendingContactItem({
      stateId: 'rejected-pending-contact',
      payload: { applicationReference: 'RA-000000527' },
      ...overrides
    })
  }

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

  test('the status tag reads "Refused" in red, like the final Refused', async () => {
    const $ = await renderDetail({ workItem: aRefusalItem() })

    const tag = $('[data-testid="work-item-state-tag"]')
    expect(squash(tag.text())).toBe('Refused')
    expect(tag.hasClass('govuk-tag--red')).toBe(true)
  })

  test('shows the persistent "Application refused" banner with the Application reference and no accreditation ID', async () => {
    const $ = await renderDetail({ workItem: aRefusalItem() })

    const banner = $(
      '[data-testid="standard-lifecycle-pending-contact-banner"]'
    )
    expect(banner.length).toBe(1)
    expect(
      squash(banner.find('.govuk-notification-banner__title').text())
    ).toBe('Application refused')
    const body = squash(
      banner.find('.govuk-notification-banner__content').text()
    )
    // RA-932 section 4: the application reference shows on a refusal too.
    expect(body).toBe(
      "Contact the applicant to tell them that their application has been refused and then confirm that you've contacted them. Application reference: RA-000000527"
    )
    // RA-948: the link goes to the Confirm applicant contact page.
    const link = banner.find(
      '[data-testid="standard-lifecycle-pending-contact-link"]'
    )
    expect(link.attr('href')).toBe(
      `/work-items/re-accreditation/${ID}/confirm-contact`
    )
    expect(link.text()).toBe("confirm that you've contacted them")
    // The only reference line is the last, so it keeps its usual gap.
    expect(
      banner
        .find('[data-testid="standard-lifecycle-application-reference"]')
        .hasClass('govuk-!-margin-bottom-1')
    ).toBe(false)
    expect(
      banner.find(
        '[data-testid="standard-lifecycle-pending-contact-accreditation-id"]'
      ).length
    ).toBe(0)
  })

  test('the banner shows on every visit, not from a flash', async () => {
    await renderDetail({ workItem: aRefusalItem() })
    const $ = await renderDetail({ workItem: aRefusalItem() })

    expect(
      $('[data-testid="standard-lifecycle-pending-contact-banner"]').length
    ).toBe(1)
    expect($('[data-testid="work-item-flash-banner"]').length).toBe(0)
  })

  test('shows no accreditation rows and no accreditation panel', async () => {
    // Even a stray accreditationId on the payload must not suggest an
    // accreditation exists for a refusal.
    const $ = await renderDetail({
      workItem: aRefusalItem({
        payload: {
          applicationReference: 'RA-000000527',
          accreditationId: ACCREDITATION_ID
        }
      })
    })

    expect($('[data-testid="re-accreditation-decision-metadata"]').length).toBe(
      0
    )
    expect($('[data-testid="re-accreditation-accreditation-id"]').length).toBe(
      0
    )
    expect($('[data-testid="re-accreditation-approval-panel"]').length).toBe(0)
    expect($.text()).not.toContain('Accreditation ID')
  })

  test('the assignment box offers only Reassign and Unassign', async () => {
    const $ = await renderDetail({ workItem: aRefusalItem() })

    const panel = $('[data-testid="case-assignment-panel"]')
    expect(
      squash(panel.find('[data-testid="assignment-current"]').text())
    ).toBe('Assigned to you')
    expect(panel.find('[data-testid="reassign-link"]').length).toBe(1)
    expect(panel.find('[data-testid="unassign-link"]').length).toBe(1)
    expect(panel.find('[data-testid="self-assign-submit"]').length).toBe(0)
    expect(panel.find('[data-testid="action-sla-extend"]').length).toBe(0)
    expect(panel.find('[data-testid="assignment-closed"]').length).toBe(0)
  })

  test('a separate box carries the primary "Confirm applicant contact" button', async () => {
    const $ = await renderDetail({ workItem: aRefusalItem() })

    const button = $('[data-testid="actions-panel"]').find(
      '[data-testid="confirm-applicant-contact-cta"]'
    )
    expect(button.length).toBe(1)
    expect(squash(button.text())).toBe('Confirm applicant contact')
    expect(button.attr('href')).toBe(
      `/work-items/re-accreditation/${ID}/confirm-contact`
    )
  })

  test('the Confirm button is disabled for a read-only user', async () => {
    const $ = await renderDetail({
      workItem: aRefusalItem(),
      headers: { 'x-test-user-role': 'support-readonly' }
    })

    const button = $('[data-testid="confirm-applicant-contact-cta"]')
    expect(button.length).toBe(1)
    expect(button.is('a')).toBe(false)
    expect(button.hasClass('app-action-link--disabled')).toBe(true)
  })

  test('hides Make determination, Query and the due-date link', async () => {
    const $ = await renderDetail({ workItem: aRefusalItem() })

    expect($('[data-testid="log-decision-cta"]').length).toBe(0)
    expect($('[data-testid="action-query"]').length).toBe(0)
    expect($('[data-testid="action-sla-extend"]').length).toBe(0)
    expect($('[data-testid="duly-make-cta"]').length).toBe(0)
  })

  test('nothing pending-contact renders on a Refused item', async () => {
    const $ = await renderDetail({
      workItem: aRefusalItem({ stateId: 'rejected' })
    })

    expect(
      $('[data-testid="standard-lifecycle-pending-contact-banner"]').length
    ).toBe(0)
    expect($('[data-testid="confirm-applicant-contact-cta"]').length).toBe(0)
  })
})
