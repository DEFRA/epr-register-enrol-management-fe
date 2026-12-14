/**
 * Query-an-application controllers (RA-291).
 *
 *  - GET  /work-items/{id}/query — the query form. Fetches the work item
 *    up front so we can confirm the application is still queryable and
 *    caption the page with its reference.
 *  - POST /work-items/{id}/query — validates sections + reason, hands off
 *    to {@link createQueryService} and PRG-redirects back to the detail
 *    page with a flash banner (AC05).
 *
 * Validation failures re-render the form in place with `.code(400)` and
 * an error summary; backend failures redirect with an error banner, the
 * same shape the withdraw flow uses.
 */

import { getWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { getUser } from '#/server/common/helpers/auth/get-user.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'

import {
  QUERY_REASON_MAX_WORDS,
  QUERY_SECTION_OPTIONS,
  buildErrorSummary,
  isOptionSelected,
  validateAddOrsQueryForm,
  validateQueryForm
} from './query.schema.js'
import { createQueryService } from './query.service.js'
import {
  isExporterApplication,
  overseasSiteAddressLines
} from './application-summary.js'
import {
  isOrsQueryType,
  UPDATE_OVERSEAS_SITE_TYPE_ID
} from '#/server/work-items/core/ors-query-type.js'
import { ADD_NEW_OVERSEAS_SITE_TYPE_ID } from '#/server/work-items/add-new-overseas-site/type-id.js'
import {
  evaluateQueryEligibility,
  QUERY_ELIGIBILITY
} from './re-accreditation-cta.js'

const VIEW_PATH = 'work-items/query'
const NOT_FOUND_VIEW = 'work-items/not-found'
const UNAVAILABLE_VIEW = 'work-items/detail-error'
const PAGE_TITLE = 'Query'

const logger = createLogger()

function detailHref(id) {
  return `/work-items/${encodeURIComponent(id)}`
}

function queryHref(id) {
  return `/work-items/${encodeURIComponent(id)}/query`
}

function breadcrumbs(id, ref) {
  return [
    { text: 'Work items', href: '/work-items' },
    { text: ref ?? 'Work item', href: detailHref(id) },
    { text: PAGE_TITLE }
  ]
}

function unavailable(h, id, error) {
  return h
    .view(UNAVAILABLE_VIEW, {
      pageTitle: 'Work item unavailable',
      heading: 'Work item unavailable',
      workItemId: id,
      error,
      breadcrumbs: [
        { text: 'Work items', href: '/work-items' },
        { text: 'Work item' }
      ]
    })
    .code(502)
}

function flashBanner(request, banner) {
  request.yar?.flash?.('flashBanner', banner)
}

/**
 * RA-367 — the checkbox items for the query form. Exporter-only sections
 * (BES/ORS) are omitted for non-exporter applications so a reprocessor
 * never sees a section its operator app cannot unlock.
 */
function sectionOptions(selected, isExporter) {
  return QUERY_SECTION_OPTIONS.filter((o) => isExporter || !o.exporterOnly).map(
    (o) => ({
      value: o.value,
      text: o.text,
      checked: isOptionSelected(o, selected)
    })
  )
}

// RA-667: a new ORS (approved or registered) is queried as an add-ORS is.
const isAddOrs = (workItem) => isOrsQueryType(workItem?.typeId)

/**
 * RA-698. The ORS an add-ORS query is about, for the form to show: its name,
 * ORS id and location (from the one site on the work item's payload).
 * RA-667: `includesBes` is false for a New registered ORS, which has no BES
 * evidence, so its query is about the ORS alone.
 */
function addOrsSiteSummary(workItem) {
  const site = workItem?.payload?.site ?? {}
  return {
    name: site.siteName ?? null,
    orsId: site.orsId ?? null,
    location: overseasSiteAddressLines(site, false).join(', ') || null,
    includesBes: !isNewRegisteredOrs(workItem)
  }
}

// RA-856: a registered update is queried about the ORS alone too.
// An update that predates the flag reads as approved, as the update summary
// and the operator backend read it, so only an explicit false is registered.
const isNewRegisteredOrs = (workItem) =>
  (workItem?.typeId === ADD_NEW_OVERSEAS_SITE_TYPE_ID &&
    workItem?.payload?.site?.selected !== true) ||
  (workItem?.typeId === UPDATE_OVERSEAS_SITE_TYPE_ID &&
    workItem?.payload?.site?.selected === false)

function renderForm(
  h,
  {
    id,
    applicationRef,
    // RA-295 AC04. Drives the "…will also be assigned to you" notice, which
    // must appear if and only if the application is currently unassigned.
    // Defaults to false so a work item we could not re-read (a backend
    // failure on the validation-error path) hides the notice rather than
    // asserting something that may not be true.
    isUnassigned = false,
    // RA-367: whether this is an exporter application. Defaults to false so
    // a work item we could not re-read hides BES/ORS rather than showing
    // sections a reprocessor cannot use.
    isExporter = false,
    // RA-698: set for an add-ORS work item, whose form is the reason alone.
    addOrs = null,
    values = { sections: [], reason: '' },
    fieldErrors = {},
    errorSummary = null,
    statusCode = 200
  }
) {
  return h
    .view(VIEW_PATH, {
      pageTitle: errorSummary ? `Error: ${PAGE_TITLE}` : PAGE_TITLE,
      heading: PAGE_TITLE,
      breadcrumbs: breadcrumbs(id, applicationRef),
      workItem: { id, applicationRef },
      isUnassigned,
      formAction: queryHref(id),
      cancelHref: detailHref(id),
      maxWords: QUERY_REASON_MAX_WORDS,
      addOrs,
      sectionItems: addOrs
        ? []
        : sectionOptions(values.sections ?? [], isExporter),
      values,
      fieldErrors,
      errorSummary
    })
    .code(statusCode)
}

async function loadWorkItem(request, h, id) {
  const user = getUser(request)
  const result = await getWorkItem({ workItemId: id, user })

  if (result.ok === false && result.status === statusCodes.notFound) {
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
        .code(statusCodes.notFound)
    }
  }

  if (!result.ok) {
    return {
      response: unavailable(
        h,
        id,
        result.error ?? `Backend returned ${result.status}`
      )
    }
  }

  return { workItem: result.workItem }
}

export function makeShowQueryController() {
  return {
    async handler(request, h) {
      const id = request.params.id
      const loaded = await loadWorkItem(request, h, id)
      if (loaded.response) {
        return loaded.response
      }

      const workItem = loaded.workItem
      // RA-000. The same gate as the detail page's Query link. A work item
      // with no state is a broken backend response (already logged at
      // Error): the unavailable page, not the "cannot be queried" redirect.
      const eligibility = evaluateQueryEligibility(workItem, {
        route: request.route.path
      })
      if (eligibility === QUERY_ELIGIBILITY.NO_STATE) {
        return unavailable(h, id, 'The work item has no state.')
      }
      if (eligibility !== QUERY_ELIGIBILITY.OK) {
        flashBanner(request, {
          type: 'error',
          text: 'This application cannot be queried in its current state.'
        })
        return h.redirect(detailHref(id))
      }

      return renderForm(h, {
        id,
        applicationRef: workItem.payload?.applicationReference ?? null,
        isUnassigned: !workItem.assignedToId,
        isExporter: isExporterApplication(workItem),
        addOrs: isAddOrs(workItem) ? addOrsSiteSummary(workItem) : null
      })
    }
  }
}

/**
 * RA-367: the work item's type is needed to validate the submitted sections
 * (exporter-only BES/ORS are invalid for a reprocessor; an add-ORS item has
 * no sections at all), so read it up front. If the lookup fails the form
 * cannot be validated against the right rules, so the failure is returned
 * for the handler to surface as the backend error banner instead.
 */
async function loadAndValidate(request, id, user) {
  const item = await getWorkItem({ workItemId: id, user })
  if (!item.ok) {
    return { lookupFailure: item }
  }
  const workItem = item.workItem
  const isExporter = isExporterApplication(workItem)
  const addOrs = isAddOrs(workItem)
  const validation = addOrs
    ? validateAddOrsQueryForm(request.payload)
    : validateQueryForm(request.payload, {
        isExporter,
        enforceExporterOnly: true
      })
  return { workItem, isExporter, addOrs, validation }
}

function formErrorModel({ id, workItem, isExporter, addOrs, validation }) {
  return {
    id,
    applicationRef: workItem.payload?.applicationReference ?? null,
    isUnassigned: !workItem.assignedToId,
    isExporter,
    addOrs: addOrs ? addOrsSiteSummary(workItem) : null,
    values: validation.values,
    fieldErrors: validation.fieldErrors,
    errorSummary: buildErrorSummary(validation.fieldErrors),
    statusCode: 400
  }
}

export function makeSubmitQueryController({
  service = createQueryService()
} = {}) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const user = getUser(request)

      const { lookupFailure, workItem, isExporter, addOrs, validation } =
        await loadAndValidate(request, id, user)

      if (lookupFailure) {
        logger.warn(
          { workItemId: id, status: lookupFailure.status },
          'Query application: work item lookup failed'
        )
        flashBanner(
          request,
          bannerForFailure({
            outcome:
              lookupFailure.status === statusCodes.notFound
                ? 'not-found'
                : 'server'
          })
        )
        return h.redirect(detailHref(id))
      }

      if (!validation.ok) {
        return renderForm(
          h,
          formErrorModel({ id, workItem, isExporter, addOrs, validation })
        )
      }

      const result = await service.raiseQuery({
        workItemId: id,
        typeId: workItem.typeId,
        sections: addOrs ? undefined : validation.value.sections,
        reason: validation.value.reason,
        user
      })

      if (result.ok) {
        flashBanner(request, {
          type: 'success',
          title: 'Query sent',
          text: 'The query has been sent to the operator and the application has been assigned to you.'
        })
        return h.redirect(detailHref(id))
      }

      logger.warn(
        { workItemId: id, outcome: result.outcome, message: result.message },
        'Query application failed'
      )

      flashBanner(request, bannerForFailure(result))
      return h.redirect(detailHref(id))
    }
  }
}

function bannerForFailure(result) {
  const title = 'Could not send the query'
  if (result.outcome === 'conflict') {
    return {
      type: 'error',
      title,
      text: 'This application cannot be queried in its current state. Refresh and try again.'
    }
  }
  if (result.outcome === 'forbidden') {
    return {
      type: 'error',
      title,
      text: 'You do not have permission to query this application.'
    }
  }
  if (result.outcome === 'not-found') {
    return { type: 'error', title, text: 'This application no longer exists.' }
  }
  if (result.outcome === 'invalid') {
    // The service guarantees a message, defaulting it if the backend
    // returned no problem-details body.
    return { type: 'error', title, text: result.message }
  }
  return {
    type: 'error',
    title,
    text: 'There was a problem sending the query. Try again.'
  }
}
