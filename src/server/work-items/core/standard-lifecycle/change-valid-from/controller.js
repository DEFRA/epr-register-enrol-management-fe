/**
 * Standard-lifecycle change-valid-from controllers (RA-800; modelled on
 * re-accreditation's RA-576 change payment date).
 *
 * Two handlers, both at `/work-items/{typeId}/{id}/change-valid-from`, each
 * factory taking the `typeId` whose routes it serves:
 *
 *  - GET: the form, showing the current valid from date. A case that is not
 *    eligible (see `./eligibility.js`, the same gate as the link) bounces to
 *    the detail page before the user types anything.
 *  - POST: validates the date (the same accreditation-year bounds as Make
 *    determination) and the reason, hands off to the service and
 *    PRG-redirects to the detail page with an "Updated" banner.
 *
 * Validation failures re-render in place with `.code(400)` and a GOV.UK error
 * summary anchored to the offending input(s). Structural failures (409, 404,
 * a wiring fault) redirect with a flash banner: a field error would be
 * misleading when the problem is not the field.
 *
 * Cancel is a plain link back to the detail page, never a form post.
 */

import { statusCodes } from '#/server/common/constants/status-codes.js'
import { getWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'
import { getUser } from '#/server/common/helpers/auth/get-user.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'

import {
  EFFECTIVE_DATE_ANCHOR,
  EFFECTIVE_DATE_ID,
  accreditationYearOf,
  effectiveDateMessage,
  isEffectiveDateErrorCode,
  validateEffectiveDate
} from '../decision/effective-date.js'
import {
  CHANGE_VALID_FROM_PAGE,
  CONFIRM_CONTACT_LINK_TEXT,
  CONFIRM_CONTACT_PAGE,
  effectiveDateLabel,
  lifecyclePageHref,
  lowerCaseLabel
} from '../lifecycle.js'
import {
  evaluateChangeValidFromEligibility,
  readValidFromDate
} from './eligibility.js'
import { formatIsoDate } from '../../format-iso-date.js'
import { isGranted } from '../states.js'
import {
  REASON_ANCHOR,
  REASON_ID,
  isReasonErrorCode,
  messageForReasonErrorCode,
  validateReason
} from './reason.js'
import { createChangeValidFromService } from './service.js'

const VIEW_PATH = 'standard-lifecycle/change-valid-from/index'
const NOT_FOUND_VIEW = 'work-items/not-found'
const UNAVAILABLE_VIEW = 'work-items/detail-error'

const WORK_ITEMS_LABEL = 'Work items'
const WORK_ITEMS_HREF = '/work-items'

/**
 * RA-813: the page's copy, which names the date as the type does ("Valid from
 * date" unless it declares another).
 */
function copyFor(typeId) {
  const label = effectiveDateLabel(typeId)
  const lower = lowerCaseLabel(label)
  return {
    label,
    lower,
    pageTitle: `Change ${lower}`,
    failureTitle: `Could not change the ${lower}`
  }
}

const EMPTY_VALUES = Object.freeze({
  day: '',
  month: '',
  year: '',
  reason: ''
})

const logger = createLogger()

function detailHref(id) {
  return `/work-items/${encodeURIComponent(id)}`
}

function changeValidFromHref(typeId, id) {
  return lifecyclePageHref(typeId, id, CHANGE_VALID_FROM_PAGE)
}

function breadcrumbs(id, ref, pageTitle) {
  return [
    { text: WORK_ITEMS_LABEL, href: WORK_ITEMS_HREF },
    { text: ref ?? 'Work item', href: detailHref(id) },
    { text: pageTitle }
  ]
}

function flashBanner(request, banner) {
  request.yar?.flash?.('flashBanner', banner)
}

function applicationRefOf(workItem) {
  return workItem?.payload?.applicationReference ?? null
}

function renderNotFound(h, id) {
  return h
    .view(NOT_FOUND_VIEW, {
      pageTitle: 'Application not found',
      heading: 'Application not found',
      workItemId: id,
      breadcrumbs: [
        { text: WORK_ITEMS_LABEL, href: WORK_ITEMS_HREF },
        { text: 'Not found' }
      ]
    })
    .code(statusCodes.notFound)
}

function renderUnavailable(h, id, result) {
  return h
    .view(UNAVAILABLE_VIEW, {
      pageTitle: 'Application unavailable',
      heading: 'Application unavailable',
      workItemId: id,
      error: result.error ?? `Backend returned ${result.status}`,
      breadcrumbs: [
        { text: WORK_ITEMS_LABEL, href: WORK_ITEMS_HREF },
        { text: 'Application' }
      ]
    })
    .code(statusCodes.badGateway)
}

function renderForm(
  h,
  {
    typeId,
    workItem,
    values = EMPTY_VALUES,
    dateErrorCode = null,
    reasonErrorCode = null,
    statusCode = statusCodes.ok
  }
) {
  const id = workItem.id
  const { label, lower, pageTitle } = copyFor(typeId)
  const dateErrorMessage = effectiveDateMessage(
    dateErrorCode,
    accreditationYearOf(workItem),
    label
  )
  const reasonErrorMessage = messageForReasonErrorCode(reasonErrorCode, lower)
  const errorItems = [
    dateErrorMessage && { text: dateErrorMessage, href: EFFECTIVE_DATE_ANCHOR },
    reasonErrorMessage && { text: reasonErrorMessage, href: REASON_ANCHOR }
  ].filter(Boolean)
  const applicationRef = applicationRefOf(workItem)

  return h
    .view(VIEW_PATH, {
      pageTitle: errorItems.length > 0 ? `Error: ${pageTitle}` : pageTitle,
      heading: pageTitle,
      dateLabel: label,
      dateLabelLower: lower,
      breadcrumbs: breadcrumbs(id, applicationRef, pageTitle),
      workItem: {
        id,
        applicationRef,
        submissionRef: workItem?.payload?.submissionReference
      },
      currentValidFromDate: readValidFromDate(workItem)?.display ?? null,
      dateInputId: EFFECTIVE_DATE_ID,
      reasonId: REASON_ID,
      formAction: changeValidFromHref(typeId, id),
      cancelHref: detailHref(id),
      values,
      dateErrorMessage,
      reasonErrorMessage,
      errorSummary:
        errorItems.length > 0
          ? { titleText: 'There is a problem', items: errorItems }
          : null
    })
    .code(statusCode)
}

function ineligibleBanner(typeId) {
  const { failureTitle, lower } = copyFor(typeId)
  return {
    type: 'error',
    title: failureTitle,
    text: `The ${lower} of this application cannot be changed.`
  }
}

function successBanner(typeId, id, isoDate, workItem) {
  return {
    type: 'success',
    title: 'Updated',
    // RA-948: the text runs into a link to Confirm applicant contact, which
    // the template ends with a full stop.
    text: `${effectiveDateLabel(typeId)} updated to ${formatIsoDate(isoDate)}. Contact the applicant to tell them and then`,
    linkText: CONFIRM_CONTACT_LINK_TEXT,
    linkHref: lifecyclePageHref(typeId, id, CONFIRM_CONTACT_PAGE),
    // RA-932 section 4: every type names the application under the banner's text.
    applicationReference: applicationRefOf(workItem),
    // RA-936: and its submission reference, when it has one (none before
    // RA-739); the banner leaves out a null one.
    submissionReference: workItem?.payload?.submissionReference ?? null,
    // It already says the applicant needs contacting, so it stands in for
    // the pending-contact banner on the render that shows it.
    replacesPendingContactBanner: true
  }
}

function bannerForFailure(typeId, result) {
  const { failureTitle: FAILURE_TITLE, lower } = copyFor(typeId)
  if (result.outcome === 'conflict') {
    return {
      type: 'error',
      title: FAILURE_TITLE,
      text: `This application has changed and its ${lower} can no longer be changed. Refresh and try again.`
    }
  }
  if (result.outcome === 'not-found') {
    return {
      type: 'error',
      title: FAILURE_TITLE,
      text: 'This application could not be found.'
    }
  }
  return {
    type: 'error',
    title: FAILURE_TITLE,
    text: `There was a problem changing the ${lower}. Try again.`
  }
}

/**
 * Bind a backend 400's `errorCode` to its field. `null` for anything else (a
 * 409, a 404, `wrong-work-item-type`, an unrecognised code), which is a
 * page-level problem.
 */
function fieldErrorsFromBackend(errorCode) {
  if (isEffectiveDateErrorCode(errorCode)) {
    return { dateErrorCode: errorCode, reasonErrorCode: null }
  }
  if (isReasonErrorCode(errorCode)) {
    return { dateErrorCode: null, reasonErrorCode: errorCode }
  }
  return null
}

function readFormValues(payload) {
  const body = payload ?? {}
  const text = (key) => (typeof body[key] === 'string' ? body[key] : '')
  return {
    day: text(`${EFFECTIVE_DATE_ID}-day`),
    month: text(`${EFFECTIVE_DATE_ID}-month`),
    year: text(`${EFFECTIVE_DATE_ID}-year`),
    reason: text(REASON_ID)
  }
}

/** GET — render the change-valid-from form. */
export function makeShowChangeValidFromController({ typeId }) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const result = await getWorkItem({
        workItemId: id,
        user: getUser(request)
      })
      if (result.ok === false && result.status === statusCodes.notFound) {
        return renderNotFound(h, id)
      }
      if (!result.ok) {
        return renderUnavailable(h, id, result)
      }

      // Guard the ROUTE, not just the link: the URL is guessable and the
      // state may have moved on since the detail page was rendered.
      const eligibility = evaluateChangeValidFromEligibility(result.workItem, {
        typeId
      })
      if (!eligibility.allowed) {
        logger.info(
          { workItemId: id, reason: eligibility.reason },
          'Change valid from date form refused'
        )
        // RA-932 section 4: browser Back after confirming applicant contact. The
        // detail page shows the application granted, so no error.
        if (!isGranted(result.workItem, { typeId })) {
          flashBanner(request, ineligibleBanner(typeId))
        }
        return h.redirect(detailHref(id))
      }

      return renderForm(h, { typeId, workItem: result.workItem })
    }
  }
}

/**
 * The POST's work item, read and re-gated: the date is bounded by its
 * accreditation year, the form re-renders with its current date, and the gate
 * must be checked against the state as it is now. Resolves to `{ workItem }`,
 * or to the `{ response }` to answer with instead.
 */
async function loadEligibleWorkItem(request, h, { typeId, id, user }) {
  const current = await getWorkItem({ workItemId: id, user })
  if (current.ok === false && current.status === statusCodes.notFound) {
    return { response: renderNotFound(h, id) }
  }
  if (!current.ok) {
    logger.warn(
      { workItemId: id, status: current.status },
      'Could not verify valid from date change eligibility'
    )
    flashBanner(request, bannerForFailure(typeId, { outcome: 'server' }))
    return { response: h.redirect(detailHref(id)) }
  }

  const eligibility = evaluateChangeValidFromEligibility(current.workItem, {
    typeId
  })
  if (!eligibility.allowed) {
    logger.warn(
      { workItemId: id, reason: eligibility.reason },
      'Blocked valid from date change: work item is not eligible'
    )
    flashBanner(request, ineligibleBanner(typeId))
    return { response: h.redirect(detailHref(id)) }
  }

  return { workItem: current.workItem }
}

/**
 * A change management-be did not make: its field errors re-render the form;
 * anything else is a banner on the detail page.
 */
function respondToFailedChange(
  request,
  h,
  { typeId, workItem, values, result }
) {
  const id = request.params.id
  logger.warn(
    {
      workItemId: id,
      outcome: result.outcome,
      status: result.status,
      errorCode: result.errorCode,
      // The backend's `detail` is developer-facing: log it, never render it.
      message: result.message
    },
    'Valid from date change failed'
  )

  const fieldErrors = fieldErrorsFromBackend(result.errorCode)
  if (fieldErrors) {
    return renderForm(h, {
      typeId,
      workItem,
      values,
      ...fieldErrors,
      statusCode: statusCodes.badRequest
    })
  }

  flashBanner(request, bannerForFailure(typeId, result))
  return h.redirect(detailHref(id))
}

/** POST — validate, submit, PRG. */
export function makeSubmitChangeValidFromController({
  typeId,
  service = createChangeValidFromService({ typeId })
}) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const user = getUser(request)
      const values = readFormValues(request.payload)

      const { workItem, response } = await loadEligibleWorkItem(request, h, {
        typeId,
        id,
        user
      })
      if (response) {
        return response
      }

      // Both fields are validated before anything is rejected so the user
      // sees every problem at once.
      const date = validateEffectiveDate(values, accreditationYearOf(workItem))
      const reason = validateReason(values.reason)
      if (!date.ok || !reason.ok) {
        return renderForm(h, {
          typeId,
          workItem,
          values,
          dateErrorCode: date.ok ? null : date.errorCode,
          reasonErrorCode: reason.ok ? null : reason.errorCode,
          statusCode: statusCodes.badRequest
        })
      }

      const result = await service.changeValidFromForWorkItem({
        workItemId: id,
        effectiveDate: date.value,
        reason: reason.value,
        user
      })

      if (!result.ok) {
        return respondToFailedChange(request, h, {
          typeId,
          workItem,
          values,
          result
        })
      }

      flashBanner(request, successBanner(typeId, id, date.value, workItem))
      return h.redirect(detailHref(id))
    }
  }
}
