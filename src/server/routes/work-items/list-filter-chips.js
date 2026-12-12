import { CHECKBOX_FILTERS } from './list-filters.js'
import {
  checkboxFilterChips,
  isCheckboxFilterKey,
  withoutCheckboxValue
} from './checkbox-filters.js'
import {
  ASSIGNEE_FILTER_ANY,
  ASSIGNEE_FILTER_MINE,
  ASSIGNEE_FILTER_UNASSIGNED,
  ASSIGNEE_FILTER_USER,
  SORT_OPTIONS,
  buildHref
} from './list-filter-state.js'

// The work-items list's "Active filters" chips: one removable tag per active
// filter value, each linking to the list without that value.

const SORT_LABEL = new Map(SORT_OPTIONS.map((o) => [o.value, o.text]))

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
    case 'applicationReference':
      next.applicationReference = ''
      break
    case 'sort':
      next.sort = null
      next.sortExplicit = false
      break
    case 'archived':
      next.includeArchived = false
      break
    default:
      // An unknown key removes nothing; only the page reset applies.
      break
  }
  return next
}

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

/**
 * Build the "Active filters" block: one removable tag per active filter value,
 * each with an href that rebuilds the query minus that one filter. Chip
 * labels are just the value ("England", "Reprocessor") — no
 * category prefix — except Sort, which keeps "Sorted by: {value}" since a
 * bare sort value reads ambiguously as a chip. Sort is included so the user
 * can revert to the default order without JavaScript (there is no explicit
 * "default" sort radio).
 */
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
  // as a chip, so it keeps its "Sorted by: " prefix.
  for (const chip of checkboxFilterChips(CHECKBOX_FILTERS, filters.selected)) {
    add(chip.key, chip.value, chip.label)
  }
  // RA-863. The chip text is the entered text itself.
  if (filters.applicationReference) {
    add(
      'applicationReference',
      filters.applicationReference,
      filters.applicationReference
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
