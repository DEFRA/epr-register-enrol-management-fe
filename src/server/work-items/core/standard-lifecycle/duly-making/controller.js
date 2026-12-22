/**
 * Standard-lifecycle duly-making controllers (RA-316; shared by every
 * opted-in type since RA-495). Each factory takes the `typeId` whose routes
 * it serves: the page is that type's, and its payment details are the ones
 * the type supplies (`standardLifecycle.readPaymentDetails`).
 *
 *  - GET  /work-items/{typeId}/{id}/duly-make — the form. Fetches
 *    the work item so the payment details can be pre-populated and so an
 *    application that is no longer duly-makeable bounces before the user
 *    types a date they cannot submit.
 *  - POST same path — validates the date (or, for a card-paid work item,
 *    that the documents are confirmed), hands off to
 *    {@link createDulyMakingService} and PRG-redirects to the detail page.
 *
 * Validation failures re-render in place with `.code(400)` and a GOV.UK
 * error summary anchored to the field at fault: the date input, or the
 * documents checkbox for a card-paid work item. Structural failures (409, 404,
 * a wiring fault) redirect with a flash banner instead: a field error would
 * be actively misleading when the problem is not the field.
 *
 * RA-782 / RA-659. A work item with no charge (an ORS update, a new
 * registered ORS, an ORS withdrawal) has no payment date: the page shows the
 * charge and payment reference as "-", asks for no
 * date, and the POST validates and sends none. management-be says which
 * (`takesPaymentDate` on `GET /work-items/{id}/duly-make`, from the work
 * item's own charge, RA-659; RA-893: only a charge above 0 takes one). When
 * that can't be read, the GET and the POST show an error page rather than
 * guess (see `duly-make-details.js`). A payment-date rejection of a work
 * item that takes none is a page-level banner: there is no field to bind it
 * to.
 *
 * AC04 — Cancel is a plain link straight back to the detail page. It is
 * deliberately NOT a form post: with no handler there is no code path that
 * could touch state, so "Cancel leaves the application in Not started" is
 * true by construction rather than by test.
 */

import { statusCodes } from '#/server/common/constants/status-codes.js'
import { getWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'
import { getUser } from '#/server/common/helpers/auth/get-user.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'
import {
  NO_PAYMENT,
  formatChargeAmount
} from '#/server/common/helpers/format/charge-amount.js'

import { hasBeenDulyMade } from '../states.js'
import { submissionReferenceCaption } from '../submission-caption.js'
import {
  DULY_MAKE_PAGE,
  getStandardLifecycle,
  lifecyclePageHref
} from '../lifecycle.js'
import { evaluateDulyMakeEligibility } from './eligibility.js'
import {
  PAYMENT_DATE_ID,
  buildDocumentsErrorSummary,
  buildPaymentDateErrorSummary,
  isPaymentDateErrorCode,
  messageForErrorCode,
  resolvePaymentReference,
  validatePaymentDate
} from './payment-date.js'
import { createDulyMakingService } from './service.js'
import { loadDulyMakeDetails } from './duly-make-details.js'
import { formatDateShortGds } from '#/config/nunjucks/filters/format-date.js'

const VIEW_PATH = 'standard-lifecycle/duly-making/index'
const NOT_FOUND_VIEW = 'work-items/not-found'
const UNAVAILABLE_VIEW = 'work-items/detail-error'

const PAGE_TITLE = 'Duly making'
const HEADING = 'Duly make the application'

/**
 * Shown when a payload field is absent. An explicit sentence rather than
 * an empty cell: a blank value on a financial screen reads as a rendering
 * fault, and the regulator cannot tell "we do not have this" from "this
 * failed to load".
 */
const NOT_PROVIDED = 'Not provided'

const logger = createLogger()

function detailHref(id) {
  return `/work-items/${encodeURIComponent(id)}`
}

function breadcrumbs(id, ref) {
  return [
    { text: 'Applications', href: '/work-items' },
    { text: ref ?? 'Application', href: detailHref(id) },
    { text: PAGE_TITLE }
  ]
}

function flashBanner(request, banner) {
  request.yar?.flash?.('flashBanner', banner)
}

/**
 * Build the read-only payment-details block.
 *
 * Both fields degrade independently — an older work item may carry neither,
 * and duly making still succeeds without them, so a missing value must
 * never block the page or the submission.
 *
 * RA-495. The raw values come from the type
 * (`standardLifecycle.readPaymentDetails`): which payload fields hold the
 * charge and the payment reference differs between types.
 *
 * RA-782. `withPaymentDate` is false for a work item that takes no payment
 * date (management-be's `takesPaymentDate`: it has no charge of its own).
 */
export function buildPaymentDetails(workItem, typeId, withPaymentDate) {
  if (!withPaymentDate) {
    return { chargeAmount: NO_PAYMENT, paymentReference: NO_PAYMENT }
  }
  const raw = getStandardLifecycle(typeId)?.readPaymentDetails?.(workItem) ?? {}
  // `formatChargeAmount` returns null for absent/non-integer only. A
  // legitimate 0 formats as "£0.00" and must NOT collapse to "Not provided" —
  // `??` rather than `||` is doing real work here.
  const charge = formatChargeAmount(raw.chargePence)
  return {
    chargeAmount: charge ?? NOT_PROVIDED,
    // No fallback to `applicationReference` — see `resolvePaymentReference`.
    // Almost every work item renders "Not provided" here today, and that
    // visibility is the point.
    paymentReference:
      resolvePaymentReference({ paymentReference: raw.paymentReference }) ??
      NOT_PROVIDED
  }
}

/**
 * The application reference for the caption and breadcrumb.
 *
 * Prefers the TOP-LEVEL field, which the framework guarantees, over the
 * duplicate inside `payload` — same value, but the payload copy comes
 * straight from Mongo without the serialiser's casing guarantees.
 */
function applicationRefOf(workItem) {
  return (
    workItem?.applicationReference ??
    workItem?.payload?.applicationReference ??
    null
  )
}

function renderForm(
  h,
  {
    typeId,
    id,
    applicationRef,
    submissionCaption = null,
    paymentDetails,
    dulyMakeDetails,
    values = { day: '', month: '', year: '' },
    errorCode = null,
    statusCode = 200
  }
) {
  const documentsError = errorCode === DOCUMENTS_NOT_CONFIRMED
  const errorMessage = documentsError ? null : messageForErrorCode(errorCode)
  return h
    .view(VIEW_PATH, {
      pageTitle:
        errorMessage || documentsError ? `Error: ${PAGE_TITLE}` : PAGE_TITLE,
      heading: HEADING,
      breadcrumbs: breadcrumbs(id, applicationRef),
      workItem: { id, applicationRef },
      submissionCaption,
      paymentDetails,
      takesPaymentDate: dulyMakeDetails.takesPaymentDate,
      dateInputId: PAYMENT_DATE_ID,
      formAction: lifecyclePageHref(typeId, id, DULY_MAKE_PAGE),
      cancelHref: detailHref(id),
      values,
      errorMessage,
      errorSummary: documentsError
        ? buildDocumentsErrorSummary(DOCUMENTS_ERROR_TEXT)
        : buildPaymentDateErrorSummary(errorCode),
      cardPayment: Boolean(dulyMakeDetails.cardPayment),
      documentsError: documentsError ? DOCUMENTS_ERROR_TEXT : null
    })
    .code(statusCode)
}

/**
 * RA-893. management-be could not say whether this work item takes a payment
 * date, so neither the form nor a submission can be trusted: an error page,
 * not a guess.
 */
function detailsUnavailable(h, id, applicationRef) {
  return h
    .view(UNAVAILABLE_VIEW, {
      pageTitle: 'Duly making unavailable',
      heading: 'Duly making unavailable',
      workItemId: id,
      error:
        'The payment details for this application could not be loaded. Try again later.',
      breadcrumbs: breadcrumbs(id, applicationRef)
    })
    .code(statusCodes.badGateway)
}

async function loadWorkItem(request, h, id) {
  const user = getUser(request)
  const result = await getWorkItem({ workItemId: id, user })

  if (result.ok === false && result.status === 404) {
    return {
      response: h
        .view(NOT_FOUND_VIEW, {
          pageTitle: 'Application not found',
          heading: 'Application not found',
          workItemId: id,
          breadcrumbs: [
            { text: 'Applications', href: '/work-items' },
            { text: 'Not found' }
          ]
        })
        .code(404)
    }
  }

  if (!result.ok) {
    return {
      response: h
        .view(UNAVAILABLE_VIEW, {
          pageTitle: 'Application unavailable',
          heading: 'Application unavailable',
          workItemId: id,
          error: result.error ?? `Backend returned ${result.status}`,
          breadcrumbs: [
            { text: 'Applications', href: '/work-items' },
            { text: 'Application' }
          ]
        })
        .code(502)
    }
  }

  return { workItem: result.workItem }
}

/** GET — render the duly-making form. */
export function makeShowDulyMakingController({ typeId }) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const loaded = await loadWorkItem(request, h, id)
      if (loaded.response) {
        return loaded.response
      }

      const workItem = loaded.workItem
      const eligibility = evaluateDulyMakeEligibility(workItem, { typeId })
      if (!eligibility.allowed) {
        logger.info(
          { workItemId: id, typeId, reason: eligibility.reason },
          'Duly making form refused'
        )
        // RA-932 section 4: browser Back after duly making (or any later step).
        // The detail page says where the item is, so no error. One never
        // duly made (withdrawn, the wrong type) still gets the banner.
        if (!hasBeenDulyMade(workItem, { typeId })) {
          flashBanner(request, {
            type: 'error',
            text: 'This application cannot be duly made in its current state.'
          })
        }
        return h.redirect(detailHref(id))
      }

      const dulyMakeDetails = await loadDulyMakeDetails({
        typeId,
        workItemId: id,
        user: getUser(request)
      })
      if (!dulyMakeDetails) {
        return detailsUnavailable(h, id, applicationRefOf(workItem))
      }
      return renderForm(h, {
        typeId,
        id,
        applicationRef: applicationRefOf(workItem),
        submissionCaption: submissionReferenceCaption(workItem),
        paymentDetails:
          cardPaymentDetails(dulyMakeDetails) ??
          buildPaymentDetails(
            workItem,
            typeId,
            dulyMakeDetails.takesPaymentDate
          ),
        dulyMakeDetails
      })
    }
  }
}

/** POST — validate, submit, PRG. */
export function makeSubmitDulyMakingController({
  typeId,
  service = createDulyMakingService({ typeId })
}) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const user = getUser(request)
      const values = paymentDateValues(request.payload)

      // RA-782: a work item with no payment date has nothing to validate or
      // send. Decided as the page that posted here decided it.
      const dulyMakeDetails = await loadDulyMakeDetails({
        typeId,
        workItemId: id,
        user
      })
      if (!dulyMakeDetails) {
        return detailsUnavailable(h, id, null)
      }
      const withDate = dulyMakeDetails.takesPaymentDate
      const paidByCard = Boolean(dulyMakeDetails.cardPayment)
      const validation = validateSubmission(
        dulyMakeDetails,
        values,
        request.payload
      )
      if (!validation.ok) {
        return renderInvalid(h, {
          typeId,
          id,
          user,
          dulyMakeDetails,
          values,
          errorCode: validation.errorCode
        })
      }

      // Deliberately no client-side re-check of eligibility here. The
      // backend re-validates state, type and terminality on every call and
      // answers 409, which is mapped below — a second GET would cost a
      // round trip and still race.
      const result = await service.dulyMakeWorkItem({
        workItemId: id,
        paymentDate: validation.value,
        user,
        withPaymentDate: withDate
      })

      if (result.ok) {
        flashBanner(request, successBanner(paidByCard, withDate))
        return h.redirect(detailHref(id))
      }

      return failed(h, request, {
        typeId,
        id,
        user,
        dulyMakeDetails,
        values,
        result
      })
    }
  }
}

/**
 * RA-720: a card-paid work item only needs the documents confirmed; one that
 * takes a payment date needs a valid date; any other needs nothing.
 */
function validateSubmission(dulyMakeDetails, values, payload) {
  if (dulyMakeDetails.cardPayment && payload?.documentsSubmitted !== 'yes') {
    return { ok: false, errorCode: DOCUMENTS_NOT_CONFIRMED }
  }
  return dulyMakeDetails.takesPaymentDate
    ? validatePaymentDate(values)
    : { ok: true, value: null }
}

function successBanner(paidByCard, withDate) {
  // RA-720: a card-paid work item records no payment date at duly making.
  return withDate && !paidByCard ? SUCCESS_BANNER : SUCCESS_BANNER_DULY_MADE
}

/** A refused duly making: log it, then bind it to the field or the page. */
function failed(
  h,
  request,
  { typeId, id, user, dulyMakeDetails, values, result }
) {
  const withDate = dulyMakeDetails.takesPaymentDate
  logger.warn(
    {
      workItemId: id,
      typeId,
      outcome: result.outcome,
      status: result.status,
      errorCode: result.errorCode,
      // The backend's `detail` is developer-facing. Log it; the user
      // sees our own copy.
      message: result.message
    },
    'Duly making failed'
  )

  // Only a payment-date rejection binds to the field, and only when the
  // page has the field. Everything else is a page-level problem and a
  // field error would point the user at the wrong thing.
  if (withDate && isPaymentDateErrorCode(result.errorCode)) {
    return renderInvalid(h, {
      typeId,
      id,
      user,
      dulyMakeDetails,
      values,
      errorCode: result.errorCode
    })
  }

  flashBanner(request, bannerForFailure(result, withDate))
  return h.redirect(detailHref(id))
}

/** The three date boxes as posted, each empty when absent. */
function paymentDateValues(payload) {
  const posted = payload ?? {}
  return {
    day: posted[`${PAYMENT_DATE_ID}-day`] ?? '',
    month: posted[`${PAYMENT_DATE_ID}-month`] ?? '',
    year: posted[`${PAYMENT_DATE_ID}-year`] ?? ''
  }
}

/**
 * Re-render the form with an error. The work item is re-read so the
 * read-only payment details survive the round trip; if that read fails the
 * page still renders, degraded, rather than turning a validation error into
 * a 502.
 */
async function renderInvalid(
  h,
  { typeId, id, user, dulyMakeDetails, values, errorCode }
) {
  const item = await getWorkItem({ workItemId: id, user })
  const withDate = dulyMakeDetails.takesPaymentDate
  return renderForm(h, {
    typeId,
    id,
    applicationRef: item.ok ? applicationRefOf(item.workItem) : null,
    submissionCaption: item.ok
      ? submissionReferenceCaption(item.workItem)
      : null,
    paymentDetails:
      cardPaymentDetails(dulyMakeDetails) ??
      (item.ok
        ? buildPaymentDetails(item.workItem, typeId, withDate)
        : unreadPaymentDetails(typeId, withDate)),
    dulyMakeDetails,
    values,
    errorCode,
    statusCode: 400
  })
}

/**
 * The payment details when the work item could not be re-read: nothing to
 * read, so the same rules as `buildPaymentDetails` apply to an empty item.
 */
function unreadPaymentDetails(typeId, withPaymentDate) {
  return buildPaymentDetails({}, typeId, withPaymentDate)
}

const DULY_MADE_TITLE = 'Application duly made'

const SUCCESS_BANNER = {
  type: 'success',
  title: DULY_MADE_TITLE,
  text: 'The payment date has been recorded and the application is now duly made.'
}

// A duly make that records no payment date: an uncharged work item (RA-782),
// or one paid by card (RA-720). The card path's text is Figma's (Case
// Management service Duly Make - Payment date, the duly-made summary after a
// card payment); the uncharged path reuses it.
const SUCCESS_BANNER_DULY_MADE = {
  type: 'success',
  title: DULY_MADE_TITLE,
  text: 'The application is now duly made.'
}

const DOCUMENTS_NOT_CONFIRMED = 'documents-not-confirmed'
const DOCUMENTS_ERROR_TEXT =
  'Confirm that all required documents have been submitted with this application'

/**
 * RA-720: the payment details GOV.UK Pay confirmed: this work item's charge, the
 * payment reference and the date it was paid. Null when there is no card payment.
 */
function cardPaymentDetails(dulyMakeDetails) {
  const card = dulyMakeDetails?.cardPayment
  if (!card) {
    return null
  }
  return {
    chargeAmount: formatChargeAmount(card.amountPence) ?? NOT_PROVIDED,
    paymentReference: card.paymentReference ?? NOT_PROVIDED,
    paymentDate: formatDateShortGds(card.paymentDate) || card.paymentDate
  }
}

const FAILURE_TITLE = 'Could not complete duly making'

/**
 * RA-782. The page sent no payment date and management-be still asked for one
 * (in practice `payment-date-required`): the two disagree about whether the
 * type takes a date. There is no field to fix and trying again changes
 * nothing. Provisional copy: not in the design, pending content design review.
 */
const PAYMENT_DATE_REFUSED_BANNER = {
  type: 'error',
  title: FAILURE_TITLE,
  text: 'There was a problem duly making this application. It has not been duly made.'
}

function bannerForFailure(result, withPaymentDate) {
  if (!withPaymentDate && isPaymentDateErrorCode(result.errorCode)) {
    return PAYMENT_DATE_REFUSED_BANNER
  }
  if (result.outcome === 'conflict') {
    return {
      type: 'error',
      title: FAILURE_TITLE,
      // 409 means the item moved under us. "Refresh and try again" is the
      // correct instruction; a field error would be a lie.
      text: 'This application has changed and can no longer be duly made. Refresh and try again.'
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
    text: 'There was a problem completing duly making. Try again.'
  }
}
