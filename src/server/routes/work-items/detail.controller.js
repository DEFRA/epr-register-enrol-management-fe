import {
  getReAccreditationPriorYear,
  getWorkItem
} from '#/server/common/helpers/backend-api/backend-api.js'
import { notificationFailureDetected } from '#/server/work-items/core/audit-log.js'
import { getWorkItemType } from '#/server/work-items/core/registry.js'
import { buildWithdrawnNotice } from '#/server/work-items/core/withdrawn-notice.js'
import { resolveDetailTemplate } from '#/server/work-items/core/templates.js'
import { createWorkItemActionsService } from '#/server/work-items/core/service.js'
import { findAssignableUser } from '#/server/work-items/core/assignees.js'
import { applyAddOverseasSiteViewModel } from '#/server/routes/add-overseas-site/view-model.js'
import { RE_ACCREDITATION_TYPE_ID } from '#/server/work-items/re-accreditation/type-id.js'
import {
  isGenericRouteRejectedActionId,
  isWithdrawActionId
} from './generic-route-action-ids.js'
import { getUser } from '#/server/common/helpers/auth/get-user.js'
import {
  isCallerInvocable,
  resolveSelfAssignLandingState,
  resolveSelfAssignTransition
} from '#/server/work-items/core/engine.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'
import { applyReAccreditationViewModel } from './re-accreditation-view-model.js'
import {
  applyStandardLifecycleViewModel,
  buildActionHint
} from './standard-lifecycle-view-model.js'
import {
  buildCaseHeader,
  buildCaseTabs,
  decorateForCaseHeader
} from './case-header.js'
import { buildAssignmentViewModel } from './assignment-view-model.js'
import {
  authoriserName,
  buildApplicationSummary,
  buildBusinessPlanPairs,
  tonnageBandLabel
} from './application-summary.js'

const logger = createLogger()

const NOT_FOUND_VIEW = 'work-items/not-found'
const UNAVAILABLE_VIEW = 'work-items/detail-error'

/**
 * Render a single work item.
 *
 * The backend's `WorkItemResponse` already carries the engine projection
 * (available actions) and the `templateVersion` the item was assessed
 * against, so we:
 *   1. Fetch it via the backend client.
 *   2. Pick the detail template registered for `(typeId, templateVersion)`,
 *      falling back to the generic core template, so historical items keep
 *      their original look even after the live module ships a new template.
 *   3. Decorate with display-name lookups so templates don't have to know
 *      about the registry.
 *
 * The action handlers below render this view in-place with an inline
 * `notice` banner on engine failure rather than redirecting, so the user
 * sees the engine's reason attached to the up-to-date detail view.
 */
export const workItemDetailController = {
  async handler(request, h) {
    return renderDetail({ request, h })
  }
}

/**
 * Apply a named action. Forwards straight to the backend, except for three
 * whole action categories refused here by id prefix — withdraw (RA-317),
 * query and resume (RA-000); see `generic-route-action-ids.js`. Those are
 * refused because Case Management never applies them through this route,
 * not because of the `callerInvocable` flag, and the route's params
 * validation requires a lower-case kebab `actionId` so the prefix checks
 * cannot be dodged by case. The rest of this note is about every OTHER id.
 *
 * ⚠ THIS HANDLER DELIBERATELY DOES NOT CHECK WHETHER THE ACTION IS ALLOWED,
 * and adding such a check here would be a real regression. Reading this in
 * isolation the omission looks like an oversight, so:
 *
 * The backend is authoritative for state changes (`docs/work-items.md`), and
 * it applies its own guard against the work item's frozen template snapshot.
 * That guard is the ONLY thing standing between a forged POST and a state
 * change — it protects every caller, not just this UI.
 *
 * The plausible wrong fix, which RA-410 makes tempting. `decorate` now hides
 * actions our own declaration marks `callerInvocable: false` (see
 * `nonInvocableActionIds`), so `reject` and `submit-for-decision` render
 * nowhere. Someone reasoning from that — or from an e2e spec asserting
 * `POST /actions/submit-for-decision` is refused — may conclude the frontend
 * is the tier that knows about invocability and add `canApplyAction` here.
 * It would make that spec pass while moving an authorisation decision into
 * the wrong tier: the route stays open to every non-browser caller, and the
 * real gate (the backend's) stops being the thing under test. If that spec
 * ever returns 200, the missing guard is management-be's.
 *
 * `core/engine.js#canApplyAction` says the same from the other side — it is
 * a mirror for inspecting a work item, never a control on this path.
 */
export function makeApplyActionController({
  service = createWorkItemActionsService()
} = {}) {
  return {
    async handler(request, h) {
      const { id, actionId } = request.params

      // RA-317 / RA-000. Reject withdraw, query and resume ids up front (see
      // `isGenericRouteRejectedActionId`). Such a POST only arrives crafted —
      // no page renders a generic-route control for them — so it gets the
      // same "action not available" rendering the app gives any unavailable
      // action, is logged at Error, and the backend is never called.
      if (isGenericRouteRejectedActionId(actionId)) {
        logger.error(
          { workItemId: id, actionId, route: request.route.path },
          'Rejected an action id the generic apply-action route never applies'
        )
        return renderDetailFromResult({
          request,
          h,
          id,
          result: {
            ok: false,
            reason: 'not-allowed',
            message: 'This action is not available.'
          },
          actionLabel: actionId
        })
      }

      const result = await service.applyAction({
        workItemId: id,
        actionId,
        user: getUser(request)
      })

      if (result.ok) {
        return h.redirect(`/work-items/${encodeURIComponent(id)}`)
      }
      return renderDetailFromResult({
        request,
        h,
        id,
        result,
        actionLabel: actionId
      })
    }
  }
}

/**
 * Assign / re-assign / claim a work item.
 *
 * The form posts an `assigneeId` plus an optional `assigneeName` snapshot.
 * The frontend looks the id up in the assignable-users directory to provide
 * an authoritative name (so the snapshot is consistent with the directory
 * even if the form omits it). Authorization is enforced server-side by the
 * backend; this handler accepts the request from any authenticated user
 * and lets the backend reject anything the caller is not allowed to do.
 */
export function makeAssignController({
  service = createWorkItemActionsService()
} = {}) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const payload = request.payload ?? {}
      const rawAssigneeId =
        typeof payload.assigneeId === 'string' ? payload.assigneeId.trim() : ''

      if (rawAssigneeId === '') {
        return renderDetailFromResult({
          request,
          h,
          id,
          result: {
            ok: false,
            reason: 'invalid',
            message: 'Choose a user to assign this work item to.'
          },
          actionLabel: 'assign work item'
        })
      }

      const directoryEntry = await findAssignableUser(rawAssigneeId)
      const assigneeName =
        directoryEntry?.name ??
        (typeof payload.assigneeName === 'string' &&
        payload.assigneeName.trim() !== ''
          ? payload.assigneeName.trim()
          : null)

      const result = await service.assign({
        workItemId: id,
        assigneeId: rawAssigneeId,
        assigneeName,
        user: getUser(request)
      })

      if (result.ok) {
        return h.redirect(`/work-items/${encodeURIComponent(id)}`)
      }
      return renderDetailFromResult({
        request,
        h,
        id,
        result,
        actionLabel: 'assign work item'
      })
    }
  }
}

/**
 * Self-assign a work item: a caseworker claims an unassigned item for
 * themselves in one click (RA-153), offered alongside the assign-to-anyone
 * picker. Distinct from `makeAssignController` since the handler derives
 * the assignee from the authenticated session, so the form carries no
 * `assigneeId` / `assigneeName` payload at all.
 *
 * RA-410. The button says "Assign to yourself and start", and now the
 * handler actually starts something: after a successful assignment it
 * applies whichever transition the work item's type marks
 * `startsOnSelfAssign` for the item's CURRENT state. For a re-accreditation
 * that is `start-assessment` ("Assessment started", RA-595), moving
 * `duly-made` into assessment.
 *
 * ⚠ The state check is the load-bearing part. RA-295 renders the assignment
 * panel in EVERY state, so this handler is reached for `queried`,
 * `awaiting-decision` and the rest. `resolveSelfAssignTransition` returns
 * `null` for all of them and self-assign stays a plain assignment with no
 * state change. Do not hoist the transition out of that guard.
 *
 * Partial failure is deliberately NOT silent and deliberately NOT rolled
 * back. The two calls cannot be made atomic from here (management-be offers
 * no combined endpoint, by design — it reserved that for the decision hop,
 * where a half-finished write would lose a terminal decision). So:
 *
 *  - assign fails            -> nothing happened; render the error in place.
 *  - assign ok, transition fails -> the assignment STANDS, and the user is
 *    told exactly that. Rolling the assignment back would need a third call
 *    that can itself fail, and would throw away a correct, useful result.
 *    The item is left assigned to the caller and still not started, which is
 *    a state they can act on (RA-595): Duly made offers Make Determination,
 *    Query and Change determination deadline directly, and submitting a
 *    determination or a deadline change runs
 *    `core/ensure-assessment-started.js`, which applies the missing start.
 */
export function makeSelfAssignController({
  service = createWorkItemActionsService()
} = {}) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const user = getUser(request)
      if (user?.id == null) {
        return renderDetailFromResult({
          request,
          h,
          id,
          result: {
            ok: false,
            reason: 'invalid',
            message: 'Could not identify the current user.'
          },
          actionLabel: 'self-assign work item'
        })
      }

      // Read the item BEFORE assigning: the transition to apply depends on
      // the state, and after a successful assign we would be reading a
      // response we did not ask for. A failure here is not fatal — the
      // assignment is still worth doing — so it degrades to "assign only"
      // rather than blocking. The missing start is recoverable: the
      // submits that need it run core/ensure-assessment-started.js.
      const current = await getWorkItem({ workItemId: id, user })
      const startTransition = current?.ok
        ? resolveSelfAssignTransition(
            getWorkItemType(current.workItem?.typeId),
            current.workItem
          )
        : null

      if (!current?.ok) {
        logger.warn(
          { workItemId: id, status: current?.status },
          'Could not read work item before self-assign; assigning without starting'
        )
      }

      const result = await service.assign({
        workItemId: id,
        assigneeId: user.id,
        assigneeName: user.name ?? null,
        user
      })

      if (!result.ok) {
        return renderDetailFromResult({
          request,
          h,
          id,
          result,
          actionLabel: 'self-assign work item'
        })
      }

      if (startTransition == null) {
        return h.redirect(`/work-items/${encodeURIComponent(id)}`)
      }

      const transitionResult = await service.applyAction({
        workItemId: id,
        actionId: startTransition.actionId,
        user
      })

      if (!transitionResult.ok) {
        return renderAssignedButNotStarted({
          request,
          h,
          id,
          startTransition,
          transitionResult
        })
      }

      return h.redirect(`/work-items/${encodeURIComponent(id)}`)
    }
  }
}

/**
 * Self-assign landed but the start transition did not. Render in place
 * rather than redirecting, so the banner sits on the page showing the (now
 * assigned, still not started) work item. The message names BOTH halves —
 * the user must not read this as "the assignment failed" and go looking for
 * it, nor as a generic error that leaves them unsure what landed.
 *
 * RA-595. There is no separate start control to retry with, and "Assign to
 * yourself and start" has gone because the caller now holds the case. The
 * module declaration says what will start it instead (`startRetryHint`), so
 * this generic handler names no type-specific action itself.
 */
function renderAssignedButNotStarted({
  request,
  h,
  id,
  startTransition,
  transitionResult
}) {
  logger.warn(
    {
      workItemId: id,
      actionId: startTransition.actionId,
      reason: transitionResult.reason,
      status: transitionResult.status
    },
    'Self-assign succeeded but the start transition failed'
  )
  return renderDetailFromResult({
    request,
    h,
    id,
    result: {
      ...transitionResult,
      message: [
        'This application has been assigned to you, but it could not be started.',
        startTransition.startRetryHint
      ]
        .filter(Boolean)
        .join(' ')
    },
    actionLabel: 'start work item'
  })
}

export function makeUnassignController({
  service = createWorkItemActionsService()
} = {}) {
  return {
    async handler(request, h) {
      const id = request.params.id
      const result = await service.unassign({
        workItemId: id,
        user: getUser(request)
      })
      if (result.ok) {
        return h.redirect(`/work-items/${encodeURIComponent(id)}`)
      }
      return renderDetailFromResult({
        request,
        h,
        id,
        result,
        actionLabel: 'unassign work item'
      })
    }
  }
}

async function renderDetail({ request, h, notice = null, statusCode = 200 }) {
  const id = request.params.id
  const user = getUser(request)
  const result = await getWorkItem({ workItemId: id, user })

  if (result.ok === false && result.status === 404) {
    return h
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

  if (!result.ok) {
    return h
      .view(UNAVAILABLE_VIEW, {
        pageTitle: 'Work item unavailable',
        heading: 'Work item unavailable',
        workItemId: id,
        error: result.error ?? `Backend returned ${result.status}`,
        breadcrumbs: [
          { text: 'Work items', href: '/work-items' },
          { text: 'Work item' }
        ]
      })
      .code(502)
  }

  const decorated = decorate(result.workItem)
  // RA-132. Layer in re-accreditation-specific UI hints (Approve button
  // visibility, terminal-state read-only mode, issued-accreditation
  // metadata) without leaking type logic into the generic decorator. The
  // backend is still the source of truth for authorisation — this only
  // controls which affordances render.
  //
  // RA-346 / RA-410. `source` is the RAW backend DTO, deliberately not
  // `decorated`. Every eligibility gate must see exactly what the
  // corresponding ROUTE sees (each type-specific controller evaluates the
  // untouched `getWorkItem` result), or the button and the URL can disagree
  // — the item renders a CTA that the route then refuses. Eligibility is a
  // domain question; it must not be asked of view-model output. The tasks
  // normalisation that originally motivated this rule is gone, but the rule
  // is not: `decorate` still rewrites and drops fields, and
  // `duly-making/eligibility.js` reads `originStateId`, which only exists on
  // the raw DTO.
  //
  // RA-495. Any other type that has opted into the Standard lifecycle gets
  // the shared lifecycle CTAs and pending-contact banner the same way.
  const typeViewModel =
    decorated.typeId === RE_ACCREDITATION_TYPE_ID
      ? applyReAccreditationViewModel({
          workItem: decorated,
          source: result.workItem,
          route: request.route.path
        })
      : applyAddOverseasSiteViewModel({
          workItem: applyStandardLifecycleViewModel({
            workItem: decorated,
            source: result.workItem
          }),
          source: result.workItem,
          route: request.route.path
        })
  // RA-948 AC2. The line that leads the actions box, read off the finished
  // view model: the type's own view model adds `canContinueReview` after
  // the Standard-lifecycle fields. Null for a type with no lifecycle step.
  const enriched = {
    ...typeViewModel,
    actionHint: buildActionHint(typeViewModel)
  }
  const templatePath = resolveDetailTemplate(
    enriched.typeId,
    enriched.templateVersion
  )

  const assignment = buildAssignmentViewModel({
    workItem: enriched,
    user
  })

  // RA-127. Single-shot success banner. `request.yar.flash(name)` returns
  // an array of every value flashed under that key and clears it; we keep
  // the first entry (creation only flashes once per redirect) and ignore
  // anything else for forward-compat.
  const flashed = request.yar?.flash?.('successBanner') ?? []
  const successBanner =
    Array.isArray(flashed) && flashed.length > 0 ? flashed[0] : null

  // RA-132. Generic single-shot banner used by approve / decision-making
  // handlers. Same one-shot read-and-clear semantics as `successBanner`.
  const flashedBanners = request.yar?.flash?.('flashBanner') ?? []
  const flashBanner =
    Array.isArray(flashedBanners) && flashedBanners.length > 0
      ? flashedBanners[0]
      : null

  // RA-211: surface an unresolved notification failure as a banner so
  // case workers know a lifecycle email (e.g. Queried) didn't reach the
  // operator, without having to open the audit log to find out.
  const notificationFailedBanner = notificationFailureDetected(
    enriched.auditLog
  )

  // RA-295 AC02. The former two-step application-details page is folded in
  // here, so the previous-year accreditation reference data it used to show
  // is fetched alongside the work item. Additive and failure-tolerant: a
  // failed lookup simply omits the section rather than failing the page.
  const priorYear = await loadPriorYear({ workItem: enriched, id, user })

  // RA-739. A type with its own summary (add-ORS) builds it; every other
  // type gets re-accreditation's.
  const buildSummary =
    getWorkItemType(enriched.typeId)?.buildApplicationSummary ??
    buildApplicationSummary
  const applicationSummary = buildSummary({ workItem: enriched })

  return h
    .view(templatePath, {
      pageTitle: `Work item ${enriched.workItemLabel}`,
      // RA-295 AC01. The case header replaces both the page heading and the
      // GOV.UK breadcrumbs on this page — it carries its own "Applications"
      // back link — so no `breadcrumbs` are passed (the layout only renders
      // them when there is more than one).
      caseHeader: buildCaseHeader({ workItem: enriched, assignment }),
      caseTabs: buildCaseTabs({
        workItemId: enriched.id,
        active: 'summary',
        typeId: enriched.typeId,
        relatedCount: enriched.payload?.submissionSize
      }),
      applicationDetails: applicationSummary.rows,
      applicationSummary,
      priorYear,
      workItem: enriched,
      assignment,
      notice,
      successBanner,
      flashBanner,
      notificationFailedBanner,
      // RA-358. A withdrawn application still renders a normal 200 detail
      // page (management-be never deletes withdrawn items), so the page has
      // to say so itself. Built from the DECORATED item, whose
      // `applicationRef` is already the RA-249-safe "human ref or null".
      withdrawnNotice: buildWithdrawnNotice(enriched)
    })
    .code(statusCode)
}

/**
 * Fetch and project the previous year's accreditation reference data for a
 * re-accreditation work item (RA-254, folded into the detail page by
 * RA-295). Returns null for any other type, and for a failed lookup — the
 * section is supplementary, so it must never break the page.
 */
async function loadPriorYear({ workItem, id, user }) {
  if (workItem.typeId !== RE_ACCREDITATION_TYPE_ID) {
    return null
  }
  const result = await getReAccreditationPriorYear({ workItemId: id, user })
  if (result?.ok !== true) {
    return null
  }
  const priorYear = result.priorYear
  // `ok: true` only means the call succeeded — a 200 carrying a null or
  // non-object body still satisfies it, and dereferencing that would throw
  // out of the handler and 500 the whole detail page. The section is
  // supplementary, so an unusable body is treated exactly like a failed
  // lookup: omit it, never break the page around it.
  if (priorYear == null || typeof priorYear !== 'object') {
    return null
  }
  const authorisers = Array.isArray(priorYear.authorisers)
    ? priorYear.authorisers
    : []
  return {
    year: priorYear.year,
    tonnageBand: tonnageBandLabel(priorYear.tonnageBand),
    authoriserLines: authorisers.map(authoriserName),
    businessPlanPairs: buildBusinessPlanPairs(priorYear.businessPlan)
  }
}

function renderDetailFromResult({ request, h, id, result, actionLabel }) {
  // Engine rejections (incomplete tasks, invalid transition, unknown action,
  // not authorised, not allowed assignment) and transport errors are
  // surfaced inline on a fresh detail render so the user sees the message
  // tied to the current state of the work item.
  request.params.id = id
  let statusCode
  if (result.reason === 'not-allowed') {
    statusCode = 409
  } else if (result.reason === 'not-authorized') {
    statusCode = 403
  } else {
    statusCode = 400
  }
  const notice = {
    kind: 'error',
    title: `Could not ${actionLabel}`,
    message: result.message ?? 'Action failed'
  }
  return renderDetail({ request, h, notice, statusCode })
}

// RA-131 / RA-295. The engine projects `sla-extend` as a normal action, but
// the UI renders it as "Change the due date" in the assignment panel rather
// than as a button in the actions list. It is therefore filtered OUT of
// `availableActions` here, and surfaced as its own `canChangeDueDate` flag.
//
// Filtering in the controller rather than skipping it in the template keeps
// `availableActions.length` honest: a work item whose ONLY action is
// sla-extend would otherwise render an "Actions" heading over an empty div
// and suppress the "No actions are currently available" message.
const SLA_EXTEND_ACTION_ID = 'sla-extend'

// RA-410. The same treatment for the transition "Assign to yourself and
// start" applies (re-accreditation's `start-assessment`, RA-595). It is
// never a button: the assignment panel's primary button applies it, and the
// determination and deadline submits apply it from Duly made.
//
// Filtered here rather than skipped in the template for the reason spelled
// out above `SLA_EXTEND_ACTION_ID`: `availableActions.length` has to stay
// honest or a `duly-made` item could render an empty actions panel with no
// empty-state message.
//
// Read off the type DECLARATION, not off the projected action: the marker is
// a frontend-only convention (management-be has no such field), so the
// registry is the only place it exists.
function selfAssignActionIds(type) {
  return new Set(
    (type?.transitions ?? [])
      .filter((t) => t.startsOnSelfAssign === true)
      .map((t) => t.actionId)
  )
}

/**
 * RA-295. Whether to offer the "Change determination deadline" link in the
 * assignment panel. The backend is NOT a backstop here:
 * SlaService.ExtendAsync validates the actor, reason, duration bounds and the
 * existence of the item and its clock, but has no terminal-state check — so
 * leaving the link ungated would let a caseworker change the due date on an
 * approved, rejected or withdrawn case. AC03's "available throughout" is
 * about ASSIGNMENT; nothing asked for deadline controls on a closed case.
 *
 * RA-572 removed the second link this flag used to gate ("Override the due
 * date", a BFF-only affordance the backend never projected). Change was
 * always the one that followed the `sla-extend` projection.
 *
 * RA-595 adds one frontend-only case: an item sitting in the `fromStateId` of
 * its type's `startsOnSelfAssign` transition (re-accreditation: `duly-made`).
 * management-be projects no `sla-extend` there and still refuses it, so the
 * submit route runs `core/ensure-assessment-started.js` first. Same marker
 * the decision CTA and that step use, so the link and the submit cannot
 * disagree.
 *
 * RA-527 follow-up adds the state that transition LANDS on
 * (re-accreditation: `assessment-started`, a started case that still reads
 * "Duly made"). management-be v18 declares `sla-extend` from it as a move to
 * `assessment-in-progress`, applied only by the deadline endpoint (not
 * caller-invocable), so it is never projected. `module.js` cannot mirror that
 * second `sla-extend` (action ids are unique there), so it is read off the
 * start transition's `toStateId` via `core/engine.js#
 * resolveSelfAssignLandingState`, the same helper `decision/eligibility.js`
 * uses for Make determination.
 *
 * Kept out of `decorate` so that function stays within the cognitive
 * complexity limit.
 */
function canChangeDueDateFor(type, workItem, projectedActions) {
  const landingStateId = resolveSelfAssignLandingState(type)
  return (
    projectedActions.some(
      (action) => action?.actionId === SLA_EXTEND_ACTION_ID
    ) ||
    resolveSelfAssignTransition(type, workItem) != null ||
    (landingStateId != null && landingStateId === workItem?.stateId)
  )
}

// RA-410. Actions the MODULE DECLARATION says the caller may not invoke.
//
// `isCallerInvocable` (core/engine.js) covers the same ground by reading the
// `callerInvocable` flag off the PROJECTED action, and its own docstring says
// the case it defends is a stale backend — a frontend deployed ahead of one.
// It cannot actually defend that case: a stale backend does not send the flag
// at all, and a missing flag means invocable (correctly, for forward-compat
// with older payloads). So the guard is silently absent in precisely the
// window it was written for.
//
// That window is live for this ticket. A backend that predates v12 still
// projects `submit-for-decision` and `reject` as caller-invocable, so between
// deploying this frontend and deploying that backend the actions panel would
// render a bare "Reject" button beside the Log decision CTA — and the generic
// `/actions/reject` route would accept it, letting a case worker refuse an
// application without ever seeing the decision page. Exactly the two-door
// decision the radio exists to collapse.
//
// Reading our own declaration closes it. Where the two disagree we HIDE:
// failing closed costs at worst an affordance the backend would have allowed,
// and the alternative costs a state change the UI was redesigned to prevent.
// The backend stays authoritative for whether an action SUCCEEDS — this only
// decides what to draw.
function nonInvocableActionIds(type) {
  return new Set(
    (type?.transitions ?? [])
      .filter((t) => t.callerInvocable === false)
      .map((t) => t.actionId)
  )
}

function decorate(workItem) {
  const type = getWorkItemType(workItem.typeId)
  // RA-364. Drop actions the backend flagged `callerInvocable: false` BEFORE
  // anything downstream reads the list — see `isCallerInvocable` for why the
  // backend projects actions the caller may not invoke.
  //
  // The filter belongs here rather than in the template loops for exactly the
  // reason the `sla-extend` filter above does: the template's
  // `availableActions.length > 0` check decides between the actions list and
  // the "No actions are currently available" message. Skipping entries inside
  // the `{% for %}` loops would leave an item whose actions are ALL
  // non-invocable rendering an empty panel with no empty-state message.
  //
  // Filtering at the source (rather than only on the rendered list) also
  // keeps `canChangeDueDate` below honest, and covers the type-specific
  // templates that override the `actionsPanel` block and re-loop over
  // `availableActions` themselves. `sla-extend` is caller-invocable, so the
  // due-date affordance is unaffected.
  const projectedActions = (
    Array.isArray(workItem.availableActions) ? workItem.availableActions : []
  ).filter(isCallerInvocable)
  const selfAssignActions = selfAssignActionIds(type)
  const declaredNonInvocable = nonInvocableActionIds(type)
  return {
    // RA-739. The type's display name and the state's display name, as every
    // work item page decorates for its case header. RA-324 (AC08):
    // the state badge colour (`stateTagClass`) comes from the shared
    // state-badge map so the detail page and the Applications list colour a
    // given status identically.
    ...decorateForCaseHeader(workItem),
    // RA-317. Drop withdraw here too, at the SAME source the RA-364
    // non-invocable / sla-extend filtering runs, so it is gone BEFORE the
    // template's `availableActions.length > 0` check. Filtering withdraw only
    // in the template loops would reintroduce the exact RA-364 anti-pattern:
    // a state whose ONLY action was withdraw would render an empty
    // `work-item-actions` container instead of the "No actions" empty state.
    // Withdraw is an operator action, never a Case Management service
    // affordance in any state.
    availableActions: projectedActions.filter(
      (action) =>
        action?.actionId !== SLA_EXTEND_ACTION_ID &&
        !isWithdrawActionId(action?.actionId) &&
        !selfAssignActions.has(action?.actionId) &&
        !declaredNonInvocable.has(action?.actionId)
    ),
    // RA-295. Gates the "Change determination deadline" link in the
    // assignment panel. See `canChangeDueDateFor`.
    canChangeDueDate: canChangeDueDateFor(type, workItem, projectedActions),
    // RA-249. A field LABELLED "Application ref" must only ever show the
    // human RA-* reference or nothing — never the work-item Guid. Do NOT
    // fall back to the id here.
    applicationRef: workItem.payload?.applicationReference ?? null,
    // RA-249. Separate navigational label for the page title, breadcrumb
    // leaf and caption ("Work item …"), where an identifier is legitimately
    // useful — so those may still fall back to the work-item id.
    workItemLabel:
      workItem.payload?.applicationReference ?? workItem.id ?? null,
    assigneeDisplayName:
      workItem.assignedToName ?? workItem.assignedToId ?? null
    // RA-295 removed `registrationId`, `siteAddressFormatted` and
    // `sitePostcode` from here. Their only consumers were the envelope
    // summary and the re-accreditation payload block, both of which are
    // gone; the operator registration id is now a reference-block row and
    // RA-245's address normalisation lives in `buildSiteAddressLines`.
    //
    // RA-410 removed `isTaskWaypoint`, `tasks` and `taskProgress`. The
    // waypoint FLAG is gone, but the waypoint CONCEPT is not: management-be
    // still reports the state a parked item will return to, renamed
    // `taskStateId` -> `originStateId`. It is read straight off the raw DTO
    // by `duly-making/eligibility.js`, which needs it undecorated, so it is
    // deliberately not re-exposed here. See `canContinueReview` in
    // `re-accreditation-view-model.js` for how the `updated` CTA survived
    // losing the flag.
  }
}
