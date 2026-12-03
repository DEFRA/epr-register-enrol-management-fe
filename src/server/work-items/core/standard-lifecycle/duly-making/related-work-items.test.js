import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('#/server/common/helpers/backend-api/backend-api.js', () => ({
  getDulyMakeDetails: vi.fn()
}))

const { getDulyMakeDetails } =
  await import('#/server/common/helpers/backend-api/backend-api.js')
const { loadDulyMakeDetails } = await import('./related-work-items.js')
const { clearWorkItemRegistry, registerWorkItemType } =
  await import('../../registry.js')

const ID = 'w-1'

function load(typeId) {
  return loadDulyMakeDetails({ typeId, workItemId: ID, user: null })
}

// RA-782 / RA-659. management-be's `takesPaymentDate` (from the work item's
// charge) decides for every type. When it cannot say, a type with payment
// details to read keeps the date and one with none (never charged) does not.
describe('loadDulyMakeDetails', () => {
  beforeEach(() => {
    getDulyMakeDetails.mockReset()
    registerWorkItemType({
      id: 'listed',
      standardLifecycle: { relatedWorkItems: true }
    })
    registerWorkItemType({
      id: 'unlisted',
      standardLifecycle: { readPaymentDetails: () => ({}) }
    })
  })

  afterEach(() => {
    clearWorkItemRegistry()
  })

  test("uses management-be's takesPaymentDate for a type that lists no related work items", async () => {
    getDulyMakeDetails.mockResolvedValue({
      ok: true,
      details: { takesPaymentDate: false, relatedWorkItems: [{ id: ID }] }
    })
    await expect(load('unlisted')).resolves.toEqual({
      relatedWorkItems: null,
      takesPaymentDate: false,
      cardPayment: null
    })
    expect(getDulyMakeDetails).toHaveBeenCalledWith({
      workItemId: ID,
      user: null
    })
  })

  test("uses management-be's takesPaymentDate over the fallback", async () => {
    getDulyMakeDetails.mockResolvedValue({
      ok: true,
      details: { takesPaymentDate: true, relatedWorkItems: [] }
    })
    await expect(load('listed')).resolves.toEqual({
      relatedWorkItems: { rows: [] },
      takesPaymentDate: true,
      cardPayment: null
    })
  })

  test('falls back to no payment date for a type with no payment details when management-be does not say', async () => {
    getDulyMakeDetails.mockResolvedValue({ ok: true, details: null })
    await expect(load('listed')).resolves.toEqual({
      relatedWorkItems: { rows: [] },
      takesPaymentDate: false,
      cardPayment: null
    })
  })

  test('falls back to no payment date for a type with no payment details when the read fails', async () => {
    getDulyMakeDetails.mockResolvedValue(undefined)
    await expect(load('listed')).resolves.toEqual({
      relatedWorkItems: { unavailable: true },
      takesPaymentDate: false
    })
  })

  test('falls back to the payment date for a type with payment details when the read fails, listing nothing', async () => {
    getDulyMakeDetails.mockResolvedValue({ ok: false, status: 500 })
    await expect(load('unlisted')).resolves.toEqual({
      relatedWorkItems: null,
      takesPaymentDate: true
    })
  })

  test('RA-720: passes on the card payment management-be confirmed', async () => {
    const cardPayment = {
      amountPence: 32800,
      totalPaidPence: 32800,
      paymentReference: 'PR/PK/EXP/50019',
      paymentDate: '2026-12-01',
      govUkPayPaymentId: 'abc'
    }
    getDulyMakeDetails.mockResolvedValue({
      ok: true,
      details: { takesPaymentDate: false, relatedWorkItems: [], cardPayment }
    })
    await expect(load('listed')).resolves.toMatchObject({
      takesPaymentDate: false,
      cardPayment
    })
  })
})
