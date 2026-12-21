import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi
} from 'vitest'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { injectWithCrumb } from '#/test-helpers/csrf.js'

import { makeShowDulyMakingController } from './controller.js'

vi.mock('#/server/common/helpers/backend-api/backend-api.js', async () => {
  const actual = await vi.importActual(
    '#/server/common/helpers/backend-api/backend-api.js'
  )
  return {
    ...actual,
    getWorkItem: vi.fn(),
    getWorkItems: vi.fn(),
    getDulyMakeDetails: vi.fn(),
    dulyMakeWorkItem: vi.fn()
  }
})

const { getWorkItem, getDulyMakeDetails, dulyMakeWorkItem } =
  await import('#/server/common/helpers/backend-api/backend-api.js')

const ID = '44444444-4444-4444-4444-444444444444'
const REF = 'RA-2026-00004'
const DETAIL_HREF = `/work-items/${ID}`
const DULY_MAKE_HREF = `/work-items/re-accreditation/${ID}/duly-make`

/**
 * Mirrors the REAL serialised envelope, verified by management-be against
 * actual response bodies rather than C# property names:
 *  - `applicationReference` exists BOTH top level and inside `payload`;
 *  - `chargeAmountPence` / `paymentReference` exist ONLY inside `payload`;
 *  - `originStateId` is always present and non-null, echoing `stateId`
 *    unless a module redirect applies.
 * Getting any of these nestings wrong makes the template read `undefined`
 * and render blank while the test still passes, so the shape matters as
 * much as the values.
 */
function aWorkItem(overrides = {}) {
  const { payload, ...rest } = overrides
  const stateId = rest.stateId ?? 'submitted'
  return {
    id: ID,
    typeId: 're-accreditation',
    templateVersion: 'v11',
    stateId,
    // Wire default: echoes `stateId`. Never null.
    originStateId: stateId,
    stateDisplayName: 'Not started',
    applicationReference: REF,
    submittedAt: '2026-04-27T10:00:00Z',
    lastModifiedAt: '2026-04-27T10:05:00Z',
    availableActions: [],
    tasks: [],
    auditLog: [],
    payload: {
      applicationReference: REF,
      chargeAmountPence: 327600,
      ...payload
    },
    ...rest
  }
}

function okWorkItem(overrides) {
  return { ok: true, workItem: aWorkItem(overrides) }
}

/**
 * Read the text of a specific summary-list cell.
 *
 * Page-wide `toContain` is not good enough for these two values: the
 * application reference also appears in the caption and breadcrumb, so
 * asserting the whole page contains it passes even when the payment
 * reference cell says something entirely different. That is how a
 * false-positive assertion survives a behaviour change.
 */
function cellText(html, testId) {
  const match = new RegExp(`data-testid="${testId}"[^>]*>([^<]*)<`).exec(html)
  return match ? match[1].trim() : null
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
  // management-be says whether a payment date is taken (RA-659 / RA-893).
  getDulyMakeDetails.mockResolvedValue({
    ok: true,
    details: { chargePence: 327600, takesPaymentDate: true }
  })
})

describe('GET the duly-making page', () => {
  // RA-893: no form when it isn't known whether to ask for a payment date.
  test('shows an error page when management-be cannot say whether a payment date is taken', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    getDulyMakeDetails.mockResolvedValue({ ok: false, status: 500 })

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })

    expect(statusCode).toBe(statusCodes.badGateway)
    expect(result).toContain('Duly making unavailable')
    expect(result).toContain(
      'The payment details for this application could not be loaded.'
    )
    expect(result).not.toContain('data-testid="duly-making-form"')
  })

  test('renders the heading, payment details and controls (AC02, AC03)', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())

    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })

    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('Duly make the application')
    // AC02 — charge and reference, pre-populated and read-only.
    expect(result).toContain('Payment details')
    expect(cellText(result, 'duly-making-charge-amount')).toBe('£3,276.00')
    // No `paymentReference` in the fixture, and there is NO fallback to
    // the application reference — so this cell is "Not provided" even
    // though REF appears elsewhere on the page. Asserted on the CELL for
    // exactly that reason.
    expect(cellText(result, 'duly-making-payment-reference')).toBe(
      'Not provided'
    )
    // AC02 — a day/month/year input, and no note field.
    expect(result).toContain('name="payment-date-day"')
    expect(result).toContain('name="payment-date-month"')
    expect(result).toContain('name="payment-date-year"')
    expect(result).not.toContain('name="note"')
    // AC03
    expect(result).toContain('Complete duly making')
  })

  test('the charge and reference are not editable inputs', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    const { result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(result).not.toContain('name="chargeAmountPence"')
    expect(result).not.toContain('name="paymentReference"')
  })

  test('AC04 — Cancel is a plain link back to the application summary', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    const { result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(result).toContain('data-testid="duly-making-cancel"')
    expect(result).toContain(`href="${DETAIL_HREF}"`)
    // An anchor, never a submit control — with no handler behind it there
    // is no code path that could change state.
    expect(result).not.toContain('name="cancel"')
  })

  test('reads the charge and reference from payload, NOT the top level', async () => {
    // Both live inside `payload`. If the nesting were wrong the template
    // would read undefined and render blank while a presence-only
    // assertion still passed, so these pin the level explicitly by making
    // the two levels disagree.
    getWorkItem.mockResolvedValue(
      okWorkItem({
        chargeAmountPence: 999900,
        paymentReference: 'TOP-LEVEL-WRONG',
        payload: {
          chargeAmountPence: 327600,
          paymentReference: 'A27ER1230040001GR'
        }
      })
    )
    const { result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(cellText(result, 'duly-making-charge-amount')).toBe('£3,276.00')
    expect(cellText(result, 'duly-making-payment-reference')).toBe(
      'A27ER1230040001GR'
    )
    expect(result).not.toContain('£9,999')
    expect(result).not.toContain('TOP-LEVEL-WRONG')
  })

  test('renders an explicit payload.paymentReference', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ payload: { paymentReference: 'A27ER1230040001GR' } })
    )
    const { result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(cellText(result, 'duly-making-payment-reference')).toBe(
      'A27ER1230040001GR'
    )
  })

  test('degrades when the payload has no charge amount', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ payload: { chargeAmountPence: undefined } })
    )
    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    // Must render, not crash — older work items predate the field.
    expect(statusCode).toBe(statusCodes.ok)
    expect(cellText(result, 'duly-making-charge-amount')).toBe('Not provided')
    expect(result).toContain('Complete duly making')
  })

  test('a zero charge renders as an amount, not as missing', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ payload: { chargeAmountPence: 0 } })
    )
    const { result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(cellText(result, 'duly-making-charge-amount')).toBe('£0.00')
  })

  test('shows a MISSING payment reference rather than substituting one', async () => {
    // The product decision this pins: `paymentReference` is structurally
    // absent on initial submission, so this is what almost every real
    // work item renders. The application reference is present and is
    // deliberately NOT used — a populated-looking field on a payment
    // reconciliation screen would hide a broken upstream feed.
    getWorkItem.mockResolvedValue(
      okWorkItem({ payload: { paymentReference: undefined } })
    )
    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(statusCode).toBe(statusCodes.ok)
    expect(cellText(result, 'duly-making-payment-reference')).toBe(
      'Not provided'
    )
    // The application reference IS available — proving the omission is a
    // choice, not an absence of data.
    expect(result).toContain(REF)
  })

  test('redirects with a banner when the item is not duly-makeable', async () => {
    getWorkItem.mockResolvedValue(okWorkItem({ stateId: 'withdrawn' }))
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(statusCode).toBe(statusCodes.redirect)
    expect(headers.location).toBe(DETAIL_HREF)
  })

  test('renders for an updated item queried during duly making', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({
        stateId: 'updated',
        originStateId: 'submitted'
      })
    )
    const { statusCode, result } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('Duly make the application')
  })

  test('refuses an updated item queried from assessment', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({
        stateId: 'updated',
        originStateId: 'assessment-in-progress'
      })
    )
    const { statusCode } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(statusCode).toBe(statusCodes.redirect)
  })

  test('renders the not-found page for an unknown work item', async () => {
    getWorkItem.mockResolvedValue({ ok: false, status: 404 })
    const { statusCode } = await server.inject({
      method: 'GET',
      url: DULY_MAKE_HREF
    })
    expect(statusCode).toBe(statusCodes.notFound)
  })
})

// RA-932 section 4. Browser Back to this page after duly making reloads it for an
// item that has moved on. The detail page shows where it is, so it goes there
// with no red "cannot be duly made" banner. An item that was never duly made
// (withdrawn, the wrong type, a waypoint with no duly-makeable origin) still
// gets the banner.
describe('GET the duly-making page for an item that cannot be duly made', () => {
  function makeToolkit() {
    const view = vi.fn(() => {
      const response = { code: vi.fn(() => response) }
      return response
    })
    return { view, redirect: vi.fn((path) => ({ redirect: path })) }
  }

  async function show(overrides) {
    getWorkItem.mockResolvedValue(okWorkItem(overrides))
    const request = { params: { id: ID }, yar: { flash: vi.fn() } }
    const h = makeToolkit()
    await makeShowDulyMakingController({ typeId: 're-accreditation' }).handler(
      request,
      h
    )
    return { h, flash: request.yar.flash }
  }

  test.each([
    [{ stateId: 'duly-made' }],
    [{ stateId: 'assessment-started' }],
    [{ stateId: 'assessment-in-progress' }],
    [{ stateId: 'awaiting-decision' }],
    [{ stateId: 'approved-pending-contact' }],
    [{ stateId: 'rejected-pending-contact' }],
    [{ stateId: 'approved' }],
    [{ stateId: 'rejected' }],
    [{ stateId: 'queried', originStateId: 'duly-made' }],
    [{ stateId: 'updated', originStateId: 'assessment-in-progress' }]
  ])(
    'an item already duly made (%o) goes back with no banner',
    async (item) => {
      const { h, flash } = await show(item)

      expect(h.view).not.toHaveBeenCalled()
      expect(h.redirect).toHaveBeenCalledWith(DETAIL_HREF)
      expect(flash).not.toHaveBeenCalled()
    }
  )

  test.each([
    [{ stateId: 'withdrawn' }],
    [{ stateId: 'updated', originStateId: 'updated' }],
    [{ typeId: 'add-overseas-site', stateId: 'submitted' }]
  ])(
    'an item never duly made (%o) goes back with the error banner',
    async (item) => {
      const { h, flash } = await show(item)

      expect(h.redirect).toHaveBeenCalledWith(DETAIL_HREF)
      expect(flash).toHaveBeenCalledWith('flashBanner', {
        type: 'error',
        text: 'This application cannot be duly made in its current state.'
      })
    }
  )
})

describe('POST the duly-making form', () => {
  const urlencoded = { 'content-type': 'application/x-www-form-urlencoded' }

  function form(fields) {
    return Object.entries(fields)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&')
  }

  async function submit(fields) {
    return injectWithCrumb(server, {
      method: 'POST',
      url: DULY_MAKE_HREF,
      payload: form(fields),
      headers: urlencoded
    })
  }

  const VALID = {
    'payment-date-day': '27',
    'payment-date-month': '3',
    'payment-date-year': '2026'
  }

  test('sends a plain YYYY-MM-DD date and redirects on success', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    dulyMakeWorkItem.mockResolvedValue({
      ok: true,
      workItem: aWorkItem({ stateId: 'duly-made' })
    })

    const { statusCode, headers } = await submit(VALID)

    expect(dulyMakeWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({
        workItemId: ID,
        paymentDate: '2026-03-27',
        typeSegment: 're-accreditation'
      })
    )
    // No time component — the backend rejects ISO timestamps.
    const { paymentDate } = dulyMakeWorkItem.mock.calls[0][0]
    expect(paymentDate).not.toContain('T')
    // PRG so a refresh cannot re-post.
    expect(statusCode).toBe(statusCodes.redirect)
    expect(headers.location).toBe(DETAIL_HREF)
  })

  // RA-893: no guessing whether a payment date is taken.
  test('shows an error page without duly making when management-be cannot say whether a payment date is taken', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    getDulyMakeDetails.mockResolvedValue({ ok: false, status: 500 })

    const { statusCode, result } = await submit(VALID)

    expect(statusCode).toBe(statusCodes.badGateway)
    expect(result).toContain('Duly making unavailable')
    expect(dulyMakeWorkItem).not.toHaveBeenCalled()
  })

  test('an empty date is rejected locally without calling the backend', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    const { statusCode, result } = await submit({
      'payment-date-day': '',
      'payment-date-month': '',
      'payment-date-year': ''
    })

    expect(dulyMakeWorkItem).not.toHaveBeenCalled()
    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toContain('govuk-error-summary')
    expect(result).toContain('Enter the payment date')
    expect(result).toContain('#payment-date-day')
  })

  test('an unreal date is rejected with the real-date message', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    const { statusCode, result } = await submit({
      'payment-date-day': '30',
      'payment-date-month': '2',
      'payment-date-year': '2026'
    })
    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toContain('Payment date must be a real date')
  })

  test('the payment details survive a validation error', async () => {
    getWorkItem.mockResolvedValue(
      okWorkItem({ payload: { paymentReference: 'A27ER1230040001GR' } })
    )
    const { result } = await submit({
      'payment-date-day': '',
      'payment-date-month': '',
      'payment-date-year': ''
    })
    // Asserted on the cells, not page-wide: the re-render path builds the
    // payment details separately from the GET path, so it needs its own
    // real check rather than one that any occurrence anywhere satisfies.
    expect(cellText(result, 'duly-making-charge-amount')).toBe('£3,276.00')
    expect(cellText(result, 'duly-making-payment-reference')).toBe(
      'A27ER1230040001GR'
    )
  })

  test('the entered values are echoed back so nothing is retyped', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    const { result } = await submit({
      'payment-date-day': '30',
      'payment-date-month': '2',
      'payment-date-year': '2026'
    })
    expect(result).toContain('value="30"')
    expect(result).toContain('value="2026"')
  })

  test.each([
    ['payment-date-in-future', 'Payment date must be today or in the past'],
    ['payment-date-too-old', 'Payment date must be within the last 12 months'],
    ['payment-date-invalid', 'Payment date must be a real date'],
    ['payment-date-required', 'Enter the payment date']
  ])(
    'binds the backend code %s to the date input as a field error',
    async (errorCode, message) => {
      getWorkItem.mockResolvedValue(okWorkItem())
      dulyMakeWorkItem.mockResolvedValue({
        ok: false,
        reason: 'invalid',
        status: 400,
        errorCode,
        message: 'developer-facing detail that must not be rendered'
      })

      const { statusCode, result } = await submit(VALID)

      expect(statusCode).toBe(statusCodes.badRequest)
      expect(result).toContain('govuk-error-summary')
      expect(result).toContain(message)
      expect(result).toContain('#payment-date-day')
      // The backend's own prose is for logs only.
      expect(result).not.toContain('developer-facing detail')
    }
  )

  test('a 409 is a page-level banner, not a field error', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    dulyMakeWorkItem.mockResolvedValue({
      ok: false,
      reason: 'conflict',
      status: 409,
      message: 'Wrong state'
    })

    const { statusCode, headers } = await submit(VALID)

    // Redirect, not an in-place field error — the problem is not the field.
    expect(statusCode).toBe(statusCodes.redirect)
    expect(headers.location).toBe(DETAIL_HREF)
  })

  test('an unrecognised errorCode is treated as page-level', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    dulyMakeWorkItem.mockResolvedValue({
      ok: false,
      reason: 'invalid',
      status: 400,
      errorCode: 'wrong-work-item-type',
      message: 'Not a re-accreditation'
    })
    const { statusCode } = await submit(VALID)
    expect(statusCode).toBe(statusCodes.redirect)
  })

  test('a 404 redirects rather than rendering a field error', async () => {
    getWorkItem.mockResolvedValue(okWorkItem())
    dulyMakeWorkItem.mockResolvedValue({
      ok: false,
      reason: 'not-found',
      status: 404,
      message: 'gone'
    })
    const { statusCode } = await submit(VALID)
    expect(statusCode).toBe(statusCodes.redirect)
  })

  test('a validation error still renders when the work item re-read fails', async () => {
    getWorkItem.mockResolvedValue({ ok: false, status: 502 })
    const { statusCode, result } = await submit({
      'payment-date-day': '',
      'payment-date-month': '',
      'payment-date-year': ''
    })
    // Degraded, but still the form with its error — not a 502.
    expect(statusCode).toBe(statusCodes.badRequest)
    expect(result).toContain('Enter the payment date')
  })
})

/**
 * AC01, rendered rather than inferred.
 *
 * The eligibility unit tests prove WHEN the CTA should show; these prove
 * the template is actually wired to that answer and that the hooks reach
 * the DOM. Worth having on its own merits, but specifically because the
 * mgmt-tests journey suite selects on `duly-make-cta` and `data-state-id`
 * and could not execute against a real stack — a broken block override
 * here would otherwise surface for the first time in CI.
 */
describe('the Duly make CTA on the application summary', () => {
  async function renderDetail(overrides) {
    getWorkItem.mockResolvedValue(okWorkItem(overrides))
    return server.inject({ method: 'GET', url: DETAIL_HREF })
  }

  test('renders the CTA in submitted, linking to the duly-making page', async () => {
    const { statusCode, result } = await renderDetail()
    expect(statusCode).toBe(statusCodes.ok)
    expect(result).toContain('data-testid="duly-make-cta"')
    expect(result).toContain(DULY_MAKE_HREF)
    expect(result).toContain('Duly make')
  })

  test('exposes the raw state id, which the visible label cannot give', async () => {
    // `assessment-in-progress` and `updated` both display as "Updated"
    // (RA-324), so the id is the only way to tell them apart in the DOM.
    const { result } = await renderDetail()
    expect(result).toContain('data-state-id="submitted"')
  })

  test('suppresses the tasks panel where duly making is the next action', async () => {
    const { result } = await renderDetail()
    expect(result).not.toContain('data-testid="tasks-panel"')
    expect(result).not.toContain('data-testid="work-item-no-tasks"')
    expect(result).not.toContain('data-testid="work-item-tasks-link"')
  })

  test('renders the CTA for an updated item queried during duly making', async () => {
    const { result } = await renderDetail({
      stateId: 'updated',
      stateDisplayName: 'Updated',
      originStateId: 'submitted'
    })
    expect(result).toContain('data-testid="duly-make-cta"')
    expect(result).toContain('data-state-id="updated"')
    expect(result).not.toContain('data-testid="tasks-panel"')
  })

  test('no CTA for an updated item queried from assessment', async () => {
    const { result } = await renderDetail({
      stateId: 'updated',
      stateDisplayName: 'Updated',
      originStateId: 'assessment-in-progress'
    })
    expect(result).not.toContain('data-testid="duly-make-cta"')
    // The distinction the journey suite needs: same visible label as the
    // case above ("Updated" is the display name of BOTH
    // `assessment-in-progress` and `updated`), different state id.
    expect(result).toContain('data-state-id="updated"')
    // RA-410. The tasks panel that used to be asserted here is gone. The
    // Continue review CTA is what an `updated` item offers now, and it must
    // still render — it is the only path out of that state.
    expect(result).toContain('data-testid="action-continue-review"')
  })

  test.each(['duly-made', 'assessment-in-progress', 'awaiting-decision'])(
    'no CTA in %s',
    async (stateId) => {
      const { result } = await renderDetail({ stateId })
      expect(result).not.toContain('data-testid="duly-make-cta"')
    }
  )

  test('no CTA on a terminal item', async () => {
    const { result } = await renderDetail({
      stateId: 'withdrawn',
      stateDisplayName: 'Withdrawn'
    })
    expect(result).not.toContain('data-testid="duly-make-cta"')
  })
})

describe('AC04 — Cancel changes nothing', () => {
  test('there is no POST route that Cancel could reach', async () => {
    // Cancel is an ordinary link to the detail page. Following it must not
    // touch the backend at all.
    getWorkItem.mockResolvedValue(okWorkItem())
    await server.inject({ method: 'GET', url: DULY_MAKE_HREF })
    expect(dulyMakeWorkItem).not.toHaveBeenCalled()
  })
})
