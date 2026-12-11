import { describe, expect, test, vi } from 'vitest'

import { createDulyMakingService } from './service.js'

const ID = '11111111-1111-1111-1111-111111111111'

function serviceWith(result) {
  const dulyMake = vi.fn().mockResolvedValue(result)
  return { service: createDulyMakingService({ dulyMake }), dulyMake }
}

describe('createDulyMakingService', () => {
  test('sends the work item id and the plain date, and nothing else', () => {
    const { service, dulyMake } = serviceWith({
      ok: true,
      workItem: { id: ID }
    })
    return service
      .dulyMakeWorkItem({
        workItemId: ID,
        paymentDate: '2026-03-27',
        withPaymentDate: true
      })
      .then(() => {
        expect(dulyMake).toHaveBeenCalledWith({
          workItemId: ID,
          paymentDate: '2026-03-27',
          user: null
        })
      })
  })

  test('returns the updated work item on success', async () => {
    const workItem = { id: ID, stateId: 'duly-made' }
    const { service } = serviceWith({ ok: true, workItem })
    await expect(
      service.dulyMakeWorkItem({
        workItemId: ID,
        paymentDate: '2026-03-27',
        withPaymentDate: true
      })
    ).resolves.toEqual({ ok: true, workItem })
  })

  test('forwards the user', async () => {
    const user = { id: 'u1', name: 'Case Worker' }
    const { service, dulyMake } = serviceWith({ ok: true, workItem: {} })
    await service.dulyMakeWorkItem({
      workItemId: ID,
      paymentDate: '2026-03-27',
      withPaymentDate: true,
      user
    })
    expect(dulyMake).toHaveBeenCalledWith(expect.objectContaining({ user }))
  })

  test('surfaces errorCode so the controller can bind it to the field', async () => {
    const { service } = serviceWith({
      ok: false,
      reason: 'invalid',
      status: 400,
      errorCode: 'payment-date-in-future',
      message: 'Payment date must not be in the future.'
    })
    await expect(
      service.dulyMakeWorkItem({
        workItemId: ID,
        paymentDate: '2027-01-01',
        withPaymentDate: true
      })
    ).resolves.toEqual({
      ok: false,
      outcome: 'invalid',
      status: 400,
      errorCode: 'payment-date-in-future',
      message: 'Payment date must not be in the future.'
    })
  })

  test('errorCode defaults to null when the backend sent none', async () => {
    const { service } = serviceWith({
      ok: false,
      reason: 'conflict',
      status: 409,
      message: 'Wrong state'
    })
    const result = await service.dulyMakeWorkItem({
      workItemId: ID,
      paymentDate: '2026-03-27',
      withPaymentDate: true
    })
    expect(result.errorCode).toBeNull()
    expect(result.outcome).toBe('conflict')
  })

  test('an unknown reason degrades to the generic server outcome', async () => {
    const { service } = serviceWith({
      ok: false,
      reason: 'teapot',
      status: 418
    })
    const result = await service.dulyMakeWorkItem({
      workItemId: ID,
      paymentDate: '2026-03-27',
      withPaymentDate: true
    })
    expect(result.outcome).toBe('server')
  })

  test.each([
    [
      'missing work item id',
      { workItemId: '', paymentDate: '2026-03-27', withPaymentDate: true }
    ],
    [
      'blank work item id',
      { workItemId: '   ', paymentDate: '2026-03-27', withPaymentDate: true }
    ],
    [
      'missing payment date',
      { workItemId: ID, paymentDate: '', withPaymentDate: true }
    ],
    [
      'non-string payment date',
      { workItemId: ID, paymentDate: 20260327, withPaymentDate: true }
    ],
    // RA-893: no guessing from the type; the caller must say.
    [
      'no say on whether a payment date is taken',
      { workItemId: ID, paymentDate: '2026-03-27' }
    ]
  ])('throws on %s rather than calling the backend', async (_label, args) => {
    const { service, dulyMake } = serviceWith({ ok: true, workItem: {} })
    await expect(service.dulyMakeWorkItem(args)).rejects.toThrow()
    expect(dulyMake).not.toHaveBeenCalled()
  })

  // RA-782. A work item with no payment date (no charge) duly makes with none.
  describe('for a work item that takes no payment date', () => {
    test('sends no payment date', async () => {
      const { service, dulyMake } = serviceWith({
        ok: true,
        workItem: { id: ID }
      })
      await expect(
        service.dulyMakeWorkItem({ workItemId: ID, withPaymentDate: false })
      ).resolves.toEqual({ ok: true, workItem: { id: ID } })
      expect(dulyMake).toHaveBeenCalledWith({
        workItemId: ID,
        paymentDate: null,
        user: null
      })
    })

    test('throws on a payment date rather than calling the backend', async () => {
      const { service, dulyMake } = serviceWith({ ok: true })
      await expect(
        service.dulyMakeWorkItem({
          workItemId: ID,
          paymentDate: '2026-03-27',
          withPaymentDate: false
        })
      ).rejects.toThrow('this work item takes no paymentDate')
      expect(dulyMake).not.toHaveBeenCalled()
    })
  })
})
