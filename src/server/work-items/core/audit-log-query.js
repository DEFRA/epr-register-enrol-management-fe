/**
 * Audit log rendering for the query `details.sections` (RA-291, RA-698).
 */

/**
 * Human-readable labels for the query `details.sections` values — the same
 * closed set the query form renders as checkboxes (RA-291). Kept local so
 * `core/` does not import from the `routes/` layer; an unknown value renders
 * verbatim rather than being dropped.
 */
const QUERY_SECTION_DISPLAY_NAMES = {
  'authority-to-issue': 'Authority to issue',
  'business-plan': 'Business plan',
  'prn-tonnage': 'PRN tonnage',
  'sampling-and-inspection-plan': 'Sampling and inspection plan',
  'broadly-equivalent-standards': 'Broadly equivalent standards (BES)',
  'overseas-reprocessing-sites': 'Overseas reprocessing sites'
}

// RA-698: the query form's one checkbox stores both keys. A past query that
// holds both reads as that one option; one holding a single key keeps its own
// label.
const BES_KEY = 'broadly-equivalent-standards'
const ORS_KEY = 'overseas-reprocessing-sites'
const COMBINED_ORS_BES_LABEL = 'Overseas reprocessing sites and BES evidence'

/**
 * Parse `details.sections` — stored by the backend as a comma-joined string
 * (`"authority-to-issue,business-plan"`) — into a list of display names.
 * Tolerates an already-split array and stray whitespace.
 */
export function queriedSectionLabels(sections) {
  let raw
  if (Array.isArray(sections)) {
    raw = sections
  } else if (typeof sections === 'string') {
    raw = sections.split(',')
  } else {
    raw = []
  }
  const keys = raw.map((value) => value.trim()).filter((value) => value !== '')
  const combined = keys.includes(BES_KEY) && keys.includes(ORS_KEY)
  return keys
    .map((value) =>
      combined && (value === BES_KEY || value === ORS_KEY)
        ? COMBINED_ORS_BES_LABEL
        : (QUERY_SECTION_DISPLAY_NAMES[value] ?? value)
    )
    .filter((label, index, labels) => labels.indexOf(label) === index)
}
