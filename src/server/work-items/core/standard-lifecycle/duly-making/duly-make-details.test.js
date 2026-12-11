import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('#/server/common/helpers/backend-api/backend-api.js', () => ({
  getDulyMakeDetails: vi.fn()
}))

const { getDulyMakeDetails } =
  await import('#/server/common/helpers/backend-api/backend-api.js')
const { loadDulyMakeDetails } = await import('./duly-make-details.js')

const ID = 'w-1'

function load() {
  return loadDulyMakeDetails({ typeId: 'any-type', workItemId: ID, user: null })
}

// RA-782 / RA-659. management-be's `takesPaymentDate` (from the work item's
// own charge) decides. RA-893: when it can't say, nothing is guessed.
describe('loadDulyMakeDetails', () => {
  beforeEach(() => {
    getDulyMakeDetails.mockReset()
  })

  test.each([true, false])(
    "uses management-be's takesPaymentDate (%s)",
    async (takes) => {
      getDulyMakeDetails.mockResolvedValue({
        ok: true,
        details: { takesPaymentDate: takes }
      })
      await expect(load()).resolves.toEqual({
        takesPaymentDate: takes,
        cardPayment: null
      })
      expect(getDulyMakeDetails).toHaveBeenCalledWith({
        workItemId: ID,
        user: null
      })
    }
  )

  test('RA-893: ignores any related work items management-be still sends', async () => {
    getDulyMakeDetails.mockResolvedValue({
      ok: true,
      details: { takesPaymentDate: true, relatedWorkItems: [{ id: 'w-2' }] }
    })
    await expect(load()).resolves.toEqual({
      takesPaymentDate: true,
      cardPayment: null
    })
  })

  test.each([
    ['the read fails', { ok: false, status: 500 }],
    ['there is no answer', undefined],
    ['the answer has no details', { ok: true, details: null }],
    [
      'the answer does not say whether a date is taken',
      { ok: true, details: { chargePence: 32800 } }
    ]
  ])('RA-893: is null when %s', async (_label, result) => {
    getDulyMakeDetails.mockResolvedValue(result)
    await expect(load()).resolves.toBeNull()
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
      details: { takesPaymentDate: false, cardPayment }
    })
    await expect(load()).resolves.toEqual({
      takesPaymentDate: false,
      cardPayment
    })
  })
})
