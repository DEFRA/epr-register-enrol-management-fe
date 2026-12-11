import {
  getSubmissionReferences,
  getWorkItems
} from '#/server/common/helpers/backend-api/backend-api.js'
import { getWorkItemType } from '#/server/work-items/core/registry.js'
import { getAssignableUsers } from '#/server/work-items/core/assignees.js'
import { stateTagClass as resolveStateTagClass } from '#/server/work-items/core/state-badge.js'
import { materialLabel } from '#/server/work-items/core/materials.js'
import { getUser } from '#/server/common/helpers/auth/get-user.js'
import { unwrapMongoDate } from '#/server/common/helpers/format/mongo-date.js'
import { config } from '#/config/config.js'
import { isExporterApplication } from './application-summary.js'
import { resolveOrganisationId, stateDisplayName } from './case-header.js'
import { requestTypeLabel } from '#/server/work-items/core/request-type-label.js'
import { CHECKBOX_FILTERS } from './list-filters.js'
import {
  buildCheckboxOptions,
  checkboxFilterRequest,
  checkboxFilterSections
} from './checkbox-filters.js'
import {
  ASSIGNEE_FILTER_MINE,
  ASSIGNEE_FILTER_UNASSIGNED,
  ASSIGNEE_FILTER_USER,
  SORT_OPTIONS,
  buildActiveFilters,
  buildFilterCounts,
  buildPagination,
  hasActiveFilters,
  readFilters,
  resolveEffectiveQuery
} from './list-filter-state.js'

const DEFAULT_PAGE_SIZE = 20

// RA-370. States in which the application assessment has NOT yet started, and
// so the card shows "Submitted on". Assessment work begins at
// 'assessment-in-progress' (that is the first state carrying assessment tasks
// — 'duly-made' carries only "Confirm registration fee paid"), so everything
// up to and including 'duly-made' is pre-assessment.
//
// This is deliberately keyed off `stateId` and NOT off the SLA clock, because
// "clock running" does NOT mean "assessment started". A duly-made item
// normally already has a clock: ReAccreditationDulyMadeHook stamps
// `SlaClock = new WorkItemSlaClock { StartedAt = now }` in the same write that
// moves the item to 'duly-made', and ReAccreditationDulyMadeSlaClockBackfill-
// Migration back-fills one onto any duly-made item still missing it (as does
// ReAccreditationDulyMadeSnapshotMigration for items it promotes). So a
// pre-assessment item WITH a running clock is the steady state of the ordinary
// journey, not an edge case — gating on the clock hid "Submitted on" for
// essentially every duly-made item. Verified end-to-end: an item taken through
// the UI reads sub=true/due=false in 'submitted', sub=true/due=true in
// 'duly-made', and sub=false/due=true after the start step
// ('start-assessment', RA-595) — until the RA-527 follow-up kept a started
// case "Duly made" (see below), after which it reads sub=true/due=true too.
//
// The two dates are therefore gated on independent signals, and there is NO
// invariant about how many of them render. Both cases below are intended:
//   - BOTH render for a clock-carrying 'duly-made' item, i.e. the normal case
//     above. Correct: the submission date is still the relevant one to show,
//     and the clock genuinely is running, so the deadline is real.
//   - NEITHER renders for a post-'duly-made' item with no clock (for
//     example, legacy data). The footer then carries "Assigned to" alone,
//     which is better than inventing a date.
//
// KNOWN PARTIAL MISS (bead epr-r2s4, separate story): 'queried' and 'updated'
// are reachable from BOTH pre-assessment ('query-during-duly-making',
// 'query-during-duly-made') and post-assessment ('query-during-assessment',
// 'query-during-decision') transitions, so `stateId` alone cannot tell whether
// assessment ever started. Such items do not show "Submitted on" even when it
// never did. Resolving that needs the originating state; do not try to patch
// it here.
//
// RA-527 follow-up. 'assessment-started' (a started case that still reads
// "Duly made") is included so its card is identical to a Duly made card:
// "Submitted on" and the due date.
const PRE_ASSESSMENT_STATE_IDS = new Set([
  'submitted',
  'duly-made',
  'assessment-started'
])

/**
 * Renders the cross-type work item list, with filter, search and pagination.
 *
 * Filters and pagination are read from the query string, validated against
 * the registered modules (so unknown values are silently dropped) and
 * forwarded to the backend. The view is GOV.UK Design system only and works
 * without JavaScript: every filter and page link is a plain `<form>` /
 * `<a>`-driven request.
 *
 * Assignee filter (RA-95): the user can narrow the list to "mine"
 * (currently signed-in user), "unassigned", or a specific user picked from
 * the assignable-users directory. Standard users see exactly the same
 * filter set; only the destructive *assign* writes are gated by role.
 */
export const workItemListController = {
  async handler(request, h) {
    const user = getUser(request)

    const effectiveQuery = resolveEffectiveQuery(request)

    // RA-863. The Submission reference options are fetched on every render,
    // before the list: a selected reference is only used when it is one of
    // them (AC09). A failed call leaves only "Select reference", and drops any
    // selected reference.
    const [submissionReferences, assignableUsers] = await Promise.all([
      loadSubmissionReferences(user),
      getAssignableUsers()
    ])
    const filters = readFilters(effectiveQuery, user, submissionReferences)

    const result = await getWorkItems({
      // Applicant type, Application type, Status, Nation and Material (see
      // CHECKBOX_FILTERS).
      ...checkboxFilterRequest(CHECKBOX_FILTERS, filters.selected),
      sort: filters.sort,
      organisation: filters.organisation,
      search: filters.search,
      assigneeId: filters.backendAssigneeId,
      unassigned: filters.backendUnassignedOnly,
      includeArchived: filters.includeArchived,
      // RA-863. Absent unless a listed reference was chosen.
      submissionReference: filters.submissionReference || undefined,
      page: filters.page,
      pageSize: DEFAULT_PAGE_SIZE,
      user
    })

    const items = result.ok ? result.items.map((item) => decorate(item)) : []

    const totalCount = result.ok ? result.totalCount : 0
    const page = result.ok ? result.page : filters.page
    const pageSize = result.ok ? result.pageSize : DEFAULT_PAGE_SIZE
    const totalPages =
      pageSize > 0 ? Math.max(1, Math.ceil(totalCount / pageSize)) : 1
    // RA-324 phase-2. The results count is just the item range + total
    // ("Showing 1-10 of 277") — no filter/sort recap, which the Active
    // filters chips already communicate. `rangeEnd` uses the actual rendered
    // item count (not `page * pageSize`) so a partial last page reports
    // correctly (e.g. "271-277 of 277").
    const rangeStart = totalCount === 0 ? 0 : (page - 1) * pageSize + 1
    const rangeEnd = totalCount === 0 ? 0 : rangeStart + items.length - 1

    return h.view('work-items/index', {
      // RA-324. Page is now the "Applications" tiles view. The nav LINK stays
      // labelled "Work items" (AC01) and the route stays /work-items (AC02);
      // only the page heading / title change. No widened container — tiles fit
      // the default constrained width, removing the horizontal-scroll table.
      pageTitle: 'Applications',
      heading: 'Applications',
      breadcrumbs: [{ text: 'Applications' }],
      ok: result.ok,
      error: result.error,
      items,
      filters,
      // RA-324 phase-2 filter sidebar model. The checkbox filter sections
      // are keyed by CHECKBOX_FILTERS key.
      checkboxSections: checkboxFilterSections(
        CHECKBOX_FILTERS,
        filters.selected
      ),
      sortOptions: buildCheckboxOptions(SORT_OPTIONS, [filters.sort]),
      submissionReferenceOptions: buildSubmissionReferenceOptions(
        submissionReferences,
        filters.submissionReference
      ),
      assigneeFilterOptions: buildAssigneeFilterOptions(filters),
      assigneeUserOptions: buildAssigneeUserOptions(
        filters.assigneeUserId,
        assignableUsers
      ),
      // Active-filters block (removable tags) + counts for the collapsible
      // section summaries.
      activeFilters: buildActiveFilters(filters, assignableUsers),
      filterCounts: buildFilterCounts(filters),
      totalCount,
      page,
      pageSize,
      totalPages,
      rangeStart,
      rangeEnd,
      pagination: buildPagination({ page, totalPages, filters }),
      // RA-127. Surface the create button only when the demo flag is on.
      showCreateWorkItem: config.get('featureFlags.workItemCreationEnabled'),
      hasFilters: hasActiveFilters(filters),
      filtersApplied: filters.filtersApplied
    })
  }
}

/**
 * RA-863. The Submission reference options, newest first. A failed call gives
 * none, so the select shows only "Select reference" and any selected
 * reference is dropped.
 */
async function loadSubmissionReferences(user) {
  const references = await getSubmissionReferences({ user })
  return references.ok ? references.submissionReferences : []
}

/**
 * RA-863. The Submission reference select's items: "Select reference" (no
 * filter) first, then each reference in the order management-be gave them
 * (newest first). Empty `submissionReferences` (the references call failed)
 * leaves only "Select reference".
 * The applied reference, if any, stays selected; otherwise "Select reference".
 */
function buildSubmissionReferenceOptions(
  submissionReferences,
  selectedReference
) {
  return [
    { value: '', text: 'Select reference', selected: !selectedReference },
    ...submissionReferences.map((reference) => ({
      value: reference,
      text: reference,
      selected: reference === selectedReference
    }))
  ]
}

function typeCardFields(type, payload, stateId) {
  return {
    // RA-739. A type's category is its card's modifier, and a type that
    // describes a site (add-ORS) shows it in place of the registration number.
    cardModifier: type?.category ?? null,
    cardSite: type?.describeCardSite?.(payload) ?? null,
    // RA-739. The card's first line starts with the request type: RA-681,
    // the type's label for this work item's payload.
    requestType: requestTypeLabel(type, payload),
    stateDisplayName: stateDisplayName(type, stateId),
    // The two card dates are gated INDEPENDENTLY — see the block comment above
    // PRE_ASSESSMENT_STATE_IDS for why, and for the cases where both or
    // neither render.
    showSubmittedOn:
      Boolean(type?.cardAlwaysShowsSubmittedOn) ||
      PRE_ASSESSMENT_STATE_IDS.has(stateId)
  }
}

function payloadCardFields(payload) {
  return {
    // RA-739. After the type's display name, the card's first line shows the
    // submission reference and request count, each when present.
    submissionReference: payload.submissionReference ?? null,
    submissionCount: formatSubmissionCount(payload.submissionSize),
    archivedAt: formatArchivedAt(payload.archivedAt),
    // RA-249. The "Application ref" must show the human RA-* reference or
    // nothing — never the work-item Guid. The card link still navigates via
    // `item.id`, so dropping the id fallback here loses no navigation.
    applicationRef: payload.applicationReference ?? null,
    orgName: payload.organisationName ?? null,
    // RA-503: operatorOrganisationId is ReEx's internal ObjectId for a real operator
    // submission — never safe to show. resolveOrganisationId prefers operatorOrgNumber and only
    // falls back to operatorOrganisationId when it is itself genuinely 6-digit numeric (an
    // admin-created work item). See case-header.js.
    orgId: resolveOrganisationId(payload),
    // RA-295 AC06. The operator's registration number on each card. NOTE:
    // this is `registrationNumber` (e.g. "EPR-100999") — deliberately NOT
    // `operatorRegistrationId` (e.g. "reg-008", RA-223's "Registration ID"),
    // which is a different field with a confusingly similar name.
    registrationNumber: payload.registrationNumber ?? null,
    // RA-324. Present the material DISPLAY LABEL on the card (e.g. "Plastic",
    // "Fibre-based composite material"), matching the filter checkboxes,
    // active-filter chips and summary — never the raw lowercase token.
    material: materialLabel(payload.material)
  }
}

function decorate(item) {
  const type = getWorkItemType(item.typeId)
  const stateId = item.stateId
  const payload = item.payload ?? {}

  // RA-412. `payload.wasteProcessingType` is the real reprocessor/exporter
  // discriminator: the operator backend has written it into every submitted
  // work-item payload since RA-314, and management-be forwards it untouched
  // (the payload is a schema-less BsonDocument). A work item submitted
  // before RA-314 carries no such field, so it falls back to "Reprocessor" —
  // the value every card showed before this fix, preserving on-screen
  // behaviour for old data. Shared with the application-summary page's own
  // BES/ORS gating so the two derivations of "is this an Exporter
  // application" can't drift apart.
  const isExporter = isExporterApplication(item)
  const applicantType = isExporter ? 'Exporter' : 'Reprocessor'

  // RA-324 phase-2. `slaState` is non-null exactly when the work item carries
  // an SLA clock, and it gates "Due on" alone.
  //
  // RA-359 part 2. A terminal/withdrawn item now reports the new `Cancelled`
  // SLA state (management-be) while keeping its `slaDueDate`. `Cancelled` is a
  // STOPPED clock, not a running one, so it must not surface a live "Due on" —
  // treat it exactly like "no active SLA". OnTrack/AtRisk/Breached unchanged.
  const slaStarted = Boolean(item.slaState) && item.slaState !== 'Cancelled'

  return {
    ...item,
    ...typeCardFields(type, payload, stateId),
    ...payloadCardFields(payload),
    stateTagClass: resolveStateTagClass(stateId),
    assigneeDisplayName: item.assignedToName ?? item.assignedToId ?? null,
    // RA-412. The card's applicant-type label — see the comment above.
    applicantType,
    // The due date is gated independently of `showSubmittedOn` — see the
    // block comment above PRE_ASSESSMENT_STATE_IDS.
    showDueDate: slaStarted,
    // Both dates arrive either as a plain ISO-8601 string or as the Mongo
    // `{ $date }` wrapper, hence `unwrapMongoDate`; null for an absent or
    // unexpected shape. The template formats each via `formatDateGds`, which
    // also yields '' for a present-but-unparseable value, so the template
    // falls through to a hyphen in every bad-input case.
    dueOn: unwrapMongoDate(item.slaDueDate),
    submittedOn: unwrapMongoDate(item.submittedAt)
  }
}

/**
 * RA-739. "(N requests)" for a submission split into more than one work item;
 * null for a single request or an absent/invalid size, so the card shows no
 * count.
 */
function formatSubmissionCount(size) {
  return Number.isInteger(size) && size > 1 ? `(${size} requests)` : null
}

/**
 * Format the archivedAt value from the payload into a GDS date, or null when
 * it is absent / unparseable.
 */
function formatArchivedAt(value) {
  const iso = unwrapMongoDate(value)
  if (!iso) {
    return null
  }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) {
    return null
  }
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London'
  })
}

function buildAssigneeFilterOptions(filters) {
  // RA-324 phase-2 Assignment radios (prototype labels). No explicit "Anyone"
  // option — the unfiltered state is simply nothing selected; the user reverts
  // to it via the active-filter tag or "Clear all filters".
  return [
    {
      value: ASSIGNEE_FILTER_MINE,
      text: 'Your applications',
      checked: filters.assigneeMode === ASSIGNEE_FILTER_MINE
    },
    {
      value: ASSIGNEE_FILTER_UNASSIGNED,
      text: 'Unassigned',
      checked: filters.assigneeMode === ASSIGNEE_FILTER_UNASSIGNED
    },
    {
      value: ASSIGNEE_FILTER_USER,
      text: 'Specific officer',
      checked: filters.assigneeMode === ASSIGNEE_FILTER_USER,
      conditional: { html: '__assignee-user-select__' }
    }
  ]
}

function buildAssigneeUserOptions(selectedUserId, assignableUsers) {
  const items = [
    { value: '', text: 'Select a user', selected: !selectedUserId }
  ]
  for (const u of assignableUsers) {
    items.push({
      value: u.id,
      text: u.name ?? u.id,
      selected: u.id === selectedUserId
    })
  }
  return items
}
