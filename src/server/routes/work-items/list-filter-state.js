import { CHECKBOX_FILTERS } from './list-filters.js'
import {
  appendCheckboxFilterParams,
  checkboxFilterParamNames,
  checkboxFilterChips,
  checkboxFilterCounts,
  isCheckboxFilterKey,
  readCheckboxFilters,
  withoutCheckboxValue
} from './checkbox-filters.js'

// The work-items list's filter state: reading it from the query (and the
// session), building the hrefs that carry it, the per-section counts and the
// "Active filters" chips. The list controller renders the page from these.

// RA-299 (AC10/AC14). yar session key the last-applied filter query is
// persisted under, scoped to this route so it can't collide with other
// session data (e.g. 'user', OAuth state). Reset on every (re-)login (see
// auth/controller.js's OAuth callback and the stub login controller — both
// call request.yar.reset() / start a fresh session), so a new session never
// inherits a previous user's filters. Only ever READ on a bare `/work-items`
// landing (no RECOGNISED_FILTER_PARAMS present) — an explicit filter-cleared
// submission always carries at least `filtersApplied=1`, so it is never
// mistaken for a bare landing and never triggers a restore.
const SESSION_FILTERS_KEY = 'workItemsListFilters'

// Every query param this route reads (see readFilters and CHECKBOX_FILTERS)
// plus the form's own filtersApplied marker and the pagination page. Used to
// tell a real filter state apart from a bare landing that merely carries an
// unrelated param.
const RECOGNISED_FILTER_PARAMS = new Set([
  ...checkboxFilterParamNames(CHECKBOX_FILTERS),
  'sort',
  'organisation',
  'search',
  'assigneeMode',
  'assigneeUserId',
  'includeArchived',
  'submissionReference',
  'filtersApplied',
  'page'
])

// RA-299 AC06. The sort token applied by default on a fresh, unfiltered
// landing (see `resolveSort` below).
const DEFAULT_SORT = 'due-date'

const ASSIGNEE_FILTER_ANY = 'any'
export const ASSIGNEE_FILTER_MINE = 'mine'
export const ASSIGNEE_FILTER_UNASSIGNED = 'unassigned'
export const ASSIGNEE_FILTER_USER = 'user'

// RA-324 phase-2. Server-side sort of the FULL filtered result set. Tokens are
// the wire contract agreed with the backend (epr-z069.6); absent = the
// backend default (newest submitted first).
export const SORT_OPTIONS = [
  { value: 'due-date', text: 'Due date' },
  { value: 'organisation', text: 'Organisation' },
  { value: 'status', text: 'Status' }
]
const SORT_VALUES = new Set(SORT_OPTIONS.map((o) => o.value))
const SORT_LABEL = new Map(SORT_OPTIONS.map((o) => [o.value, o.text]))

/**
 * The query the list is rendered from (RA-299 AC10/12/14): `?clear=1` drops
 * the saved filters and gives the default view; a query carrying a recognised
 * filter param is saved as the last-applied state and used as-is; anything
 * else restores the saved filters, if any, else uses the request's own query.
 */
export function resolveEffectiveQuery(request) {
  // RA-299 AC10/14. A genuinely bare landing (NO query string at all — not
  // even `?filtersApplied=1`) restores the last-applied filters from the
  // yar session, if any were saved this session. Any request WITH a query
  // string (a real filter-form submission, a chip-removal link, a
  // pagination link, a bookmarked filtered URL, ...) is itself the
  // "last-applied" state and overwrites the saved value. This keeps the
  // AC06/AC08 hard defaults (due-date sort, "mine" assignee) reserved for
  // the true first-ever bare landing of a session — restored filters are
  // used as-is, defaults are never re-applied on top of them.
  // RA-299 AC12. "Clear all filters" must forget the saved state as well as
  // the current query. It cannot simply link to a bare `/work-items`: that
  // is the restore path above, so the filters the user just cleared would
  // come straight back. `?clear=1` drops the saved filters and lands on the
  // AC06/AC08 default view with no active-filter chips.
  const isClearAll = request.query.clear === '1'
  // Only a query string carrying at least one param we actually understand
  // counts as "the user applied filters". An incidental param on an external
  // link (a tracking tag on a shared/bookmarked URL, say) must not be read as
  // an empty filter submission that silently overwrites the saved filters.
  const hasFilterParams = Object.keys(request.query).some((k) =>
    RECOGNISED_FILTER_PARAMS.has(k)
  )
  if (isClearAll) {
    request.yar.clear(SESSION_FILTERS_KEY)
    return {}
  }
  if (hasFilterParams) {
    request.yar.set(SESSION_FILTERS_KEY, request.query)
    return request.query
  }
  return request.yar.get(SESSION_FILTERS_KEY) || request.query
}

export function readFilters(query, user, submissionReferences) {
  // Hidden form marker that lets the controller distinguish 'user
  // submitted the filter form' from 'fresh GET of /work-items'. Without
  // this, role-based defaults (e.g. nation) would silently re-apply when
  // the user explicitly cleared them (RA-125). Computed up-front: the
  // RA-299 sort/assignee defaults below need it too.
  const filtersApplied = query.filtersApplied === '1'

  // The checkbox filters' values, keyed by CHECKBOX_FILTERS key.
  const selected = readCheckboxFilters(CHECKBOX_FILTERS, query, {
    user,
    filtersApplied
  })

  // Sort: one of the agreed tokens, else the RA-299 AC06 filtersApplied-aware
  // default (mirrors the Nation filter's default in CHECKBOX_FILTERS).
  // `sortExplicit` tracks whether the user actually chose the sort (vs it
  // being silently defaulted) so buildActiveFilters can suppress a spurious
  // "Sorted by: Due date" chip for the default.
  const { value: sort, explicit: sortExplicit } = resolveSort(
    query.sort,
    filtersApplied
  )

  // Combined "Organisation name or ID" search (backend matches org name OR
  // operatorOrganisationId). Replaces the phase-1 orgId/orgName/registrationId
  // inputs.
  const organisation =
    typeof query.organisation === 'string' ? query.organisation.trim() : ''

  // Preserved free-text search param (no dedicated input in the new UI, but
  // honoured for bookmarked links / existing behaviour).
  const search = typeof query.search === 'string' ? query.search.trim() : ''

  const page = clampPositiveInt(query.page, 1)

  // RA-299 AC08/09. Mirrors the Nation default's filtersApplied-aware shape
  // exactly: an explicit `assigneeMode` value wins; a form submission
  // (filtersApplied) with no assignee option ticked honours that as "show
  // all"; otherwise (a fresh, non-explicit landing) default to "mine".
  // `assigneeModeExplicit` mirrors `sortExplicit`: false for the silent
  // default, so it doesn't render as a removable active-filter chip.
  const { value: assigneeMode, explicit: assigneeModeExplicit } =
    resolveAssigneeMode(query.assigneeMode, filtersApplied)
  const assigneeUserId =
    typeof query.assigneeUserId === 'string' &&
    query.assigneeUserId.trim() !== ''
      ? query.assigneeUserId.trim()
      : null

  const { backendAssigneeId, backendUnassignedOnly } = resolveBackendAssignee(
    assigneeMode,
    assigneeUserId,
    user
  )

  const includeArchived =
    query.includeArchived === 'true' || query.includeArchived === '1'

  const submissionReference = readSubmissionReference(
    query,
    submissionReferences
  )

  return {
    selected,
    sort,
    sortExplicit,
    organisation,
    search,
    page,
    assigneeMode,
    assigneeModeExplicit,
    assigneeUserId,
    backendAssigneeId,
    backendUnassignedOnly,
    includeArchived,
    submissionReference,
    filtersApplied
  }
}

/**
 * Translate the UI-facing assignee filter into the backend's
 * (assigneeId, unassignedOnly) shape. "Mine" needs a logged-in user; if
 * somehow we don't have one, treat it as no filter rather than crashing.
 */
function resolveBackendAssignee(assigneeMode, assigneeUserId, user) {
  if (assigneeMode === ASSIGNEE_FILTER_MINE && user?.id) {
    return { backendAssigneeId: user.id, backendUnassignedOnly: false }
  }
  if (assigneeMode === ASSIGNEE_FILTER_UNASSIGNED) {
    return { backendAssigneeId: null, backendUnassignedOnly: true }
  }
  if (assigneeMode === ASSIGNEE_FILTER_USER && assigneeUserId) {
    return { backendAssigneeId: assigneeUserId, backendUnassignedOnly: false }
  }
  return { backendAssigneeId: null, backendUnassignedOnly: false }
}

/**
 * RA-863 AC09. The submission reference, kept only when it is exactly one of
 * the references management-be listed; anything else (unlisted, empty,
 * repeated) is dropped silently as '', so it is never sent to the backend.
 */
function readSubmissionReference(query, submissionReferences) {
  return submissionReferences.includes(query.submissionReference)
    ? query.submissionReference
    : ''
}

/**
 * Resolve the active sort order (RA-299 AC06).
 *
 * An explicit, recognised `sort` query value always wins. A present-but-
 * unrecognised value (e.g. a stale/bookmarked `sort=sideways`) is treated as
 * an explicit "no sort" — same as the pre-RA-299 behaviour for junk input —
 * rather than reviving the default. Only a genuinely ABSENT `sort` param,
 * on a request that is not an explicit filter-form submission
 * (`filtersApplied`), defaults to `DEFAULT_SORT` ('due-date'). The returned
 * `explicit` flag is false for the defaulted case so the caller (
 * `buildActiveFilters`) can avoid rendering a spurious "Sorted by: Due date"
 * chip for a value the user never actually chose.
 */
function resolveSort(rawValue, filtersApplied) {
  if (SORT_VALUES.has(rawValue)) {
    return { value: rawValue, explicit: true }
  }
  if (rawValue !== undefined) {
    return { value: null, explicit: false }
  }
  if (filtersApplied) {
    return { value: null, explicit: false }
  }
  return { value: DEFAULT_SORT, explicit: false }
}

/**
 * Resolve the active assignee filter mode (RA-299 AC08/09).
 *
 * Mirrors `resolveSort` above: an explicit, recognised `assigneeMode` value
 * wins; a present-but-unrecognised value is an explicit "no filter" (matches
 * the pre-RA-299 behaviour); a genuinely ABSENT `assigneeMode`, on a request
 * that is not an explicit filter-form submission, defaults to "mine" so a
 * caseworker's own queue is pre-selected without having to apply the filter
 * every time. A submitted form with no assignee option ticked
 * (`filtersApplied` true, `assigneeMode` absent) honours that as "show all",
 * exactly like the Nation default (list-filters.js) does for an emptied
 * nation selection (RA-125).
 */
function resolveAssigneeMode(rawValue, filtersApplied) {
  if (
    rawValue === ASSIGNEE_FILTER_MINE ||
    rawValue === ASSIGNEE_FILTER_UNASSIGNED ||
    rawValue === ASSIGNEE_FILTER_USER
  ) {
    return { value: rawValue, explicit: true }
  }
  if (rawValue !== undefined) {
    return { value: ASSIGNEE_FILTER_ANY, explicit: false }
  }
  if (filtersApplied) {
    return { value: ASSIGNEE_FILTER_ANY, explicit: false }
  }
  return { value: ASSIGNEE_FILTER_MINE, explicit: false }
}

function clampPositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback
}

/**
 * Build a govuk-pagination compatible structure. Hidden when there is only
 * one page. Each href preserves the active filters.
 */
export function buildPagination({ page, totalPages, filters }) {
  if (totalPages <= 1) {
    return null
  }

  const makeHref = (target) => buildHref({ ...filters, page: target })

  const items = []
  for (let i = 1; i <= totalPages; i++) {
    items.push({
      number: i,
      href: makeHref(i),
      current: i === page
    })
  }

  return {
    previous: page > 1 ? { href: makeHref(page - 1) } : null,
    next: page < totalPages ? { href: makeHref(page + 1) } : null,
    items
  }
}

function buildHref(filters) {
  // `filters` always comes from readFilters (directly, or via a spread in
  // withoutFilter / buildPagination), so every checkbox filter has an array of
  // values — no nullish guards needed.
  const params = new URLSearchParams()
  appendCheckboxFilterParams(params, CHECKBOX_FILTERS, filters.selected)
  // RA-299 AC06. Only carry `sort=` forward when it was an explicit user
  // choice — a silently-defaulted sort must not "leak" into the URL as if it
  // were user-chosen (readFilters re-derives the same default on every
  // request where filtersApplied is still false, so nothing is lost by
  // omitting it here).
  if (filters.sort && filters.sortExplicit) {
    params.append('sort', filters.sort)
  }
  // Carry the form-submission marker through pagination/back-links so
  // role-based defaults don't silently re-apply mid-paging (RA-125).
  if (filters.filtersApplied) {
    params.append('filtersApplied', '1')
  }
  if (filters.includeArchived) {
    params.append('includeArchived', 'true')
  }
  if (filters.search) {
    params.append('search', filters.search)
  }
  if (filters.organisation) {
    params.append('organisation', filters.organisation)
  }
  // RA-863. Pagination and the other chips keep the applied reference.
  if (filters.submissionReference) {
    params.append('submissionReference', filters.submissionReference)
  }
  // RA-299 AC08/09. Same reasoning as `sort` above: only carry
  // `assigneeMode=` forward when it was an explicit user choice, so the
  // silent "mine" default doesn't leak into pagination/chip-removal hrefs as
  // if the user had picked it (readFilters re-derives the same default on
  // every request where filtersApplied is still false).
  if (
    filters.assigneeModeExplicit &&
    filters.assigneeMode !== ASSIGNEE_FILTER_ANY
  ) {
    params.append('assigneeMode', filters.assigneeMode)
    if (
      filters.assigneeMode === ASSIGNEE_FILTER_USER &&
      filters.assigneeUserId
    ) {
      params.append('assigneeUserId', filters.assigneeUserId)
    }
  }
  if (filters.page && filters.page > 1) {
    params.append('page', String(filters.page))
  }
  const qs = params.toString()
  return qs === '' ? '/work-items' : `/work-items?${qs}`
}

/**
 * Per-section counts for the collapsible filter section summaries
 * ("N selected"). Assignment / sort / organisation are single-select, so each
 * contributes 0 or 1.
 */
export function buildFilterCounts(filters) {
  return {
    ...checkboxFilterCounts(CHECKBOX_FILTERS, filters.selected),
    // RA-299 AC08/09/AC06: gated on the *explicit* flag, not the resolved
    // value, so the AC06/AC08 silent defaults (due-date sort, "mine"
    // assignee) don't count as an "active filter" — they must not flip the
    // empty-state message to "No work items match your filters." or open/
    // count the collapsible section on a plain default landing.
    assignment: filters.assigneeModeExplicit ? 1 : 0,
    sort: filters.sortExplicit ? 1 : 0,
    organisation: filters.organisation ? 1 : 0,
    submissionReference: filters.submissionReference ? 1 : 0,
    archived: filters.includeArchived ? 1 : 0
  }
}

/** True when any filter (or the archived / free-text search) is active. */
export function hasActiveFilters(filters) {
  // The archived count covers `includeArchived`.
  return (
    Object.values(buildFilterCounts(filters)).some((count) => count > 0) ||
    filters.search !== ''
  )
}

function assigneeUserName(userId, assignableUsers) {
  return assignableUsers.find((u) => u.id === userId)?.name ?? userId
}

/**
 * Clone the active filters with a single value removed, so a removal link can
 * rebuild the query without that one filter. Always resets to page 1 (the
 * result set changes) and stamps `filtersApplied` so the nation role-default
 * cannot silently re-apply (RA-125).
 */
function withoutFilter(filters, key, value) {
  const next = { ...filters, page: 1, filtersApplied: true }
  if (isCheckboxFilterKey(CHECKBOX_FILTERS, key)) {
    next.selected = withoutCheckboxValue(filters.selected, key, value)
    return next
  }
  switch (key) {
    case 'assignment':
      next.assigneeMode = ASSIGNEE_FILTER_ANY
      next.assigneeModeExplicit = false
      next.assigneeUserId = null
      break
    case 'organisation':
      next.organisation = ''
      break
    case 'submissionReference':
      next.submissionReference = ''
      break
    case 'sort':
      next.sort = null
      next.sortExplicit = false
      break
    case 'archived':
      next.includeArchived = false
      break
  }
  return next
}

/**
 * Build the "Active filters" block: one removable tag per active filter value,
 * each with an href that rebuilds the query minus that one filter. Chip
 * labels are just the value ("England", "Reprocessor") — no
 * category prefix — except Sort, which keeps "Sorted by: {value}" since a
 * bare sort value reads ambiguously as a chip. Sort is included so the user
 * can revert to the default order without JavaScript (there is no explicit
 * "default" sort radio).
 */
/** The "Active filters" chip label for the assignment section, or `null`. */
function buildAssignmentChipLabel(filters, assignableUsers) {
  if (!filters.assigneeModeExplicit) {
    return null
  }
  if (filters.assigneeMode === ASSIGNEE_FILTER_MINE) {
    return 'Your applications'
  }
  if (filters.assigneeMode === ASSIGNEE_FILTER_UNASSIGNED) {
    return 'Unassigned'
  }
  if (filters.assigneeMode === ASSIGNEE_FILTER_USER && filters.assigneeUserId) {
    return assigneeUserName(filters.assigneeUserId, assignableUsers)
  }
  return null
}

export function buildActiveFilters(filters, assignableUsers) {
  // Every value below has already been validated by readFilters against its
  // option list, so the label lookups always resolve — no `?? value` fallback.
  const chips = []
  const add = (key, value, label) =>
    chips.push({
      key,
      label,
      href: buildHref(withoutFilter(filters, key, value))
    })

  // RA-324 prototype fix: chips show ONLY the value (e.g. "England",
  // "Reprocessor") — no "Nation:" / "Type:" category prefix,
  // since the category is inferable from the value itself. Sort is the sole
  // exception (kept below): a bare sort value ("Due date") reads ambiguously
  // as a chip, so it keeps its "Sorted by: " prefix. An option's `chip`, if
  // set, can differ from its text.
  for (const chip of checkboxFilterChips(CHECKBOX_FILTERS, filters.selected)) {
    add(chip.key, chip.value, chip.label)
  }
  // RA-863. The chip text is the reference itself (e.g. SUB-2026-0001).
  if (filters.submissionReference) {
    add(
      'submissionReference',
      filters.submissionReference,
      filters.submissionReference
    )
  }
  // RA-299 AC08/09. Only render the assignment chip for an EXPLICIT
  // selection — the silent "mine" default must not appear as a removable
  // chip (there'd be nothing meaningful to "remove" back to; the user just
  // wouldn't see a chip for the view they're already on).
  const assignmentChipLabel = buildAssignmentChipLabel(filters, assignableUsers)
  if (assignmentChipLabel) {
    add('assignment', null, assignmentChipLabel)
  }
  if (filters.organisation) {
    add('organisation', filters.organisation, filters.organisation)
  }
  // RA-299 AC06. Same reasoning as assignment above: only an EXPLICIT sort
  // choice renders a "Sorted by: " chip — the silent due-date default must
  // not appear as one (the prototype screenshot shows no such chip).
  if (filters.sortExplicit) {
    add('sort', filters.sort, `Sorted by: ${SORT_LABEL.get(filters.sort)}`)
  }
  if (filters.includeArchived) {
    add('archived', 'true', 'Archived')
  }

  // `?clear=1` rather than a bare `/work-items` so the handler also drops the
  // session-persisted filters (RA-299 AC12) instead of restoring them.
  return { chips, clearAllHref: '/work-items?clear=1' }
}
