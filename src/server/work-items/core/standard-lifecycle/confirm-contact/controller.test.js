import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('#/server/common/helpers/backend-api/backend-api.js', () => ({
  getReAccreditationPriorYear: vi.fn(),
  getWorkItem: vi.fn()
}))

vi.mock('#/server/common/helpers/auth/get-user.js', () => ({
  getUser: vi.fn(() => ({ id: 'u-1', name: 'Alice' }))
}))

vi.mock('#/server/common/helpers/logging/logger.js', () => ({
  createLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() })
}))

import { getWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'
import {
  clearWorkItemRegistry,
  registerWorkItemType
} from '#/server/work-items/core/registry.js'
import { addOverseasSiteType } from '#/server/work-items/add-overseas-site/module.js'
import { reAccreditationType } from '#/server/work-items/re-accreditation/module.js'
import { withdrawOverseasSiteType } from '#/server/work-items/withdraw-overseas-site/module.js'

import {
  makeShowConfirmContactController,
  makeSubmitConfirmContactController
} from './controller.js'

// RA-495. The success banner's wording comes from the type: re-accreditation
// keeps the default ("accreditation is granted / refused"), add-ORS supplies
// its own. Registers the REAL type declarations, as the plugin does at boot.
beforeEach(() => {
  vi.clearAllMocks()
  clearWorkItemRegistry()
  registerWorkItemType(reAccreditationType)
  registerWorkItemType(addOverseasSiteType)
  registerWorkItemType(withdrawOverseasSiteType)
})

function makeToolkit() {
  const view = vi.fn(() => {
    const response = { code: vi.fn(() => response) }
    return response
  })
  return { view, redirect: vi.fn((path) => ({ redirect: path })) }
}

async function confirmContact(typeId, stateId) {
  getWorkItem.mockResolvedValue({
    ok: true,
    workItem: { id: 'wi-1', typeId, stateId, payload: {} }
  })
  const service = {
    confirmApplicantContact: vi.fn().mockResolvedValue({ ok: true })
  }
  const request = {
    params: { id: 'wi-1' },
    payload: { applicantContacted: 'yes' },
    yar: { flash: vi.fn() }
  }
  const h = makeToolkit()

  await makeSubmitConfirmContactController({ typeId, service }).handler(
    request,
    h
  )

  expect(h.redirect).toHaveBeenCalledWith('/work-items/wi-1')
  return request.yar.flash
}

describe('makeSubmitConfirmContactController success banner', () => {
  test.each([
    [
      're-accreditation',
      'approved-pending-contact',
      'The applicant has been contacted and their accreditation is granted.'
    ],
    [
      're-accreditation',
      'rejected-pending-contact',
      'The applicant has been contacted and their accreditation is refused.'
    ],
    [
      'add-overseas-site',
      'approved-pending-contact',
      'The applicant has been contacted and the overseas reprocessing site has been added to their accreditation.'
    ],
    [
      'add-overseas-site',
      'rejected-pending-contact',
      'The applicant has been contacted and the overseas reprocessing site has not been added to their accreditation.'
    ]
  ])('%s from %s flashes "%s"', async (typeId, stateId, text) => {
    const flash = await confirmContact(typeId, stateId)

    expect(flash).toHaveBeenCalledTimes(1)
    expect(flash).toHaveBeenCalledWith('flashBanner', {
      type: 'success',
      title: 'Applicant contacted',
      text
    })
  })
})

// RA-812: an approval that came straight here (AC04) shows the banner
// the decision flashed. RA-932 AC10: every type names its case
// "Application reference".
describe('makeShowConfirmContactController', () => {
  const APPROVED_BANNER = {
    type: 'success',
    title: 'Application approved',
    text: 'The application was approved. You now need to contact the applicant about the decision.',
    applicationReference: 'IYC-ORS-2027-00005'
  }

  async function show(typeId, { stateId, reference, flashed = [] }) {
    getWorkItem.mockResolvedValue({
      ok: true,
      workItem: {
        id: 'wi-1',
        typeId,
        stateId,
        payload: { applicationReference: reference }
      }
    })
    const request = {
      params: { id: 'wi-1' },
      yar: { flash: vi.fn(() => flashed) }
    }
    const h = makeToolkit()
    await makeShowConfirmContactController({ typeId }).handler(request, h)
    return { h, flash: request.yar.flash }
  }

  test('an ORS withdrawal shows the flashed banner and its Application reference', async () => {
    const { h, flash } = await show('withdraw-overseas-site', {
      stateId: 'approved-pending-contact',
      reference: 'IYC-ORS-2027-00005',
      flashed: [APPROVED_BANNER]
    })

    expect(flash).toHaveBeenCalledWith('flashBanner')
    expect(h.view).toHaveBeenCalledWith(
      'standard-lifecycle/confirm-contact/index',
      expect.objectContaining({
        caption: 'Application reference IYC-ORS-2027-00005',
        flashBanner: APPROVED_BANNER
      })
    )
  })

  test('re-accreditation says "Application reference" and has no banner when nothing was flashed', async () => {
    const { h } = await show('re-accreditation', {
      stateId: 'approved-pending-contact',
      reference: 'RA-REF-001'
    })

    expect(h.view).toHaveBeenCalledWith(
      'standard-lifecycle/confirm-contact/index',
      expect.objectContaining({
        caption: 'Application reference RA-REF-001',
        flashBanner: null
      })
    )
  })

  // RA-932: as the Change valid from date page's caption, with no reference.
  test('with no application reference the caption says just "Application reference"', async () => {
    const { h } = await show('re-accreditation', {
      stateId: 'approved-pending-contact',
      reference: undefined
    })

    expect(h.view).toHaveBeenCalledWith(
      'standard-lifecycle/confirm-contact/index',
      expect.objectContaining({ caption: 'Application reference' })
    )
  })

  test('an item no longer pending contact goes to the detail page and leaves the banner for it', async () => {
    const { h, flash } = await show('withdraw-overseas-site', {
      stateId: 'approved',
      reference: 'IYC-ORS-2027-00005',
      flashed: [APPROVED_BANNER]
    })

    expect(h.redirect).toHaveBeenCalledWith('/work-items/wi-1')
    expect(flash).not.toHaveBeenCalled()
  })
})
