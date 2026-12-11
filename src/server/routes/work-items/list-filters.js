import { NATION_OPTIONS } from '#/server/work-items/core/nations.js'
import {
  MATERIAL_FILTER_OPTIONS,
  toBackendMaterialTokens
} from '#/server/work-items/core/materials.js'
import { NATION_ROLE_MAP } from '#/server/common/helpers/auth/auth-scopes.js'

// "Applicant type" (RA-324, relabelled by RA-299): who is applying, the
// accreditation's own waste processing type. Every work item type carries it
// as `payload.wasteProcessingType`, so it is sent only as the backend's
// `wasteProcessingTypes` filter, which narrows whatever "Application type"
// selected (RA-739: it used to add a `re-accreditation` typeId, which widened
// an In-year change selection and hid add-ORS items from an Exporter one).
// The URL keeps its RA-324 values: `typeId=re-accreditation` is Reprocessor
// and `typeId=exporter` is Exporter.
//
// management-be matches "exporter" case-insensitively and treats any other
// value as "not exporter", which includes pre-RA-314 items with no
// `wasteProcessingType` (read everywhere as reprocessor). So it is sent only
// when exactly one of the two is ticked: both, or neither, is "either
// applicant type" (GDS checkbox-group OR), not a narrowing to one kind.
const EXPORTER_TYPE_FILTER = {
  // UI/URL token for the Applicant type checkbox (`typeId=exporter`).
  typeIdToken: 'exporter',
  // Sent to the backend's `WasteProcessingTypes` filter param, matched
  // case-insensitively against `payload.wasteProcessingType` (see
  // isExporterApplication in application-summary.js). Confirmed against
  // management-be#118, which matches with a `^exporter$` regex and the `i`
  // flag — RA-314's operator-be itself writes the lowercase wire value
  // `"exporter"`, but this constant's casing does not need to mirror either
  // of those exactly given the case-insensitive match.
  wasteProcessingType: 'Exporter'
}

// Sent to the backend's `WasteProcessingTypes` filter param to narrow a
// Reprocessor-only Applicant-type selection — see the block comment above.
// management-be#118 has no dedicated "reprocessor" match: any value other
// than a literal case-insensitive "exporter" hits its `$not` branch, so this
// string's exact casing is arbitrary in the same way EXPORTER_TYPE_FILTER's
// comment describes, and it is what makes the filter include pre-RA-314
// items with no `wasteProcessingType` field (Mongo's `$not` on a `$regex`
// already matches a missing field).
const REPROCESSOR_WASTE_PROCESSING_TYPE = 'Reprocessor'

// The re-accreditation work item typeId; also the Reprocessor URL value.
const RE_ACCREDITATION_TYPE_ID = 're-accreditation'
const TYPE_FILTER_OPTIONS = [
  { value: RE_ACCREDITATION_TYPE_ID, text: 'Reprocessor' },
  { value: EXPORTER_TYPE_FILTER.typeIdToken, text: 'Exporter' }
]

// RA-299 AC01/15, flattened by RA-863. A SECOND, distinct type-style filter:
// "Application type" (what kind of application it is), separate from
// "Applicant type" (who is applying) above. It alone sets the backend's
// `typeIds`, submitted via a separate `applicationType=` query param so the
// two checkbox groups don't collide in the form / active-filter chips.
//
// Each option lists the work item typeIds it stands for; the ticked options
// are OR'd, so the backend gets the union of their typeIds. Nothing ticked
// sends no typeId, which is no type restriction at all.
//
// "Accreditation", "Registration application", "Payment of annual
// registration fee" and "Tonnage band upgrade" have no work item type yet, so
// they are given not-yet-existing typeIds and correctly return zero results
// via the backend's `builder.In(w => w.TypeId, typeIds)` until those types
// exist. `upgrade-tonnage-band` is the operator's change type value. "New
// ORS" covers a brand-new ORS (`add-new-overseas-site`, RA-659) and adding an
// existing registered ORS (`add-overseas-site`).
//
// RA-863 replaced the RA-739 "In-year change" category option and the RA-681
// "In-year change" / "ORS management" sections with the in-year options
// below. Their old values (`applicationType=in-year-change`, `inYearChange=`,
// `orsManagement=`) in bookmarks or saved sessions are dropped as unknown.
const APPLICATION_TYPE_FILTER_OPTIONS = [
  {
    value: RE_ACCREDITATION_TYPE_ID,
    text: 'Re-accreditation',
    typeIds: [RE_ACCREDITATION_TYPE_ID]
  },
  { value: 'accreditation', text: 'Accreditation', typeIds: ['accreditation'] },
  {
    value: 'registration-application',
    text: 'Registration application',
    typeIds: ['registration-application']
  },
  {
    value: 'annual-fee-payment',
    text: 'Payment of annual registration fee',
    typeIds: ['annual-fee-payment']
  },
  {
    value: 'new-ors',
    text: 'New ORS',
    typeIds: ['add-new-overseas-site', 'add-overseas-site']
  },
  {
    value: 'update-ors',
    text: 'Update ORS',
    typeIds: ['update-overseas-site']
  },
  {
    value: 'withdraw-ors',
    text: 'Withdraw ORS',
    typeIds: ['withdraw-overseas-site']
  },
  {
    value: 'tonnage-band-upgrade',
    text: 'Tonnage band upgrade',
    typeIds: ['upgrade-tonnage-band']
  }
]
const APPLICATION_TYPE_OPTION_BY_VALUE = new Map(
  APPLICATION_TYPE_FILTER_OPTIONS.map((o) => [o.value, o])
)

// RA-324 phase-2. The "Status" filter groups the backend state ids under the
// AC06 labels. The single "Updated" option deliberately expands to BOTH
// `assessment-in-progress` and `updated` (they share the "Updated" label), so
// the UI shows one checkbox while the backend receives both state ids. The
// `value` is the stable UI/URL token (submitted via `status=`), decoupled from
// the raw `stateId` backend param.
//
// RA-527 follow-up. "Duly made" likewise expands to `duly-made` AND
// `assessment-started` (a started case, which still reads "Duly made"), so a
// started case is found under "Duly made" and never under "Updated".
const STATUS_FILTER_OPTIONS = [
  { value: 'submitted', text: 'Not started', stateIds: ['submitted'] },
  {
    value: 'duly-made',
    text: 'Duly made',
    stateIds: ['duly-made', 'assessment-started']
  },
  {
    value: 'updated',
    text: 'Updated',
    stateIds: ['assessment-in-progress', 'updated']
  },
  {
    value: 'awaiting-decision',
    text: 'Awaiting decision',
    stateIds: ['awaiting-decision']
  },
  { value: 'queried', text: 'Queried', stateIds: ['queried'] },
  // RA-527. Approved at step 1, applicant not yet contacted. Its own option,
  // separate from "Granted".
  {
    value: 'approved-pending-contact',
    text: 'Approved',
    stateIds: ['approved-pending-contact']
  },
  { value: 'approved', text: 'Granted', stateIds: ['approved'] },
  // RA-527. A step 1 refusal (`rejected-pending-contact`) reads "Refused",
  // the same as the final `rejected` state, so the one "Refused" option
  // covers both, as "Updated" does above.
  {
    value: 'rejected',
    text: 'Refused',
    stateIds: ['rejected', 'rejected-pending-contact']
  },
  { value: 'withdrawn', text: 'Withdrawn', stateIds: ['withdrawn'] }
]
const STATUS_OPTION_BY_VALUE = new Map(
  STATUS_FILTER_OPTIONS.map((o) => [o.value, o])
)

/**
 * RA-412. The backend filter for Applicant type: only when exactly one of
 * Exporter/Reprocessor is ticked (see EXPORTER_TYPE_FILTER above).
 */
function wasteProcessingTypesFor(typeIds) {
  const exporterSelected = typeIds.includes(EXPORTER_TYPE_FILTER.typeIdToken)
  const reprocessorSelected = typeIds.includes(RE_ACCREDITATION_TYPE_ID)
  if (exporterSelected === reprocessorSelected) {
    return []
  }
  return [
    exporterSelected
      ? EXPORTER_TYPE_FILTER.wasteProcessingType
      : REPROCESSOR_WASTE_PROCESSING_TYPE
  ]
}

/**
 * RA-125. The Nation filter's default when none is submitted: the user's
 * nation when they have exactly one nation role, so regulators see their own
 * queue first. A submitted filter form with every nation unchecked is
 * honoured as "all nations", so they can see another nation's queue.
 */
function defaultNations({ user, filtersApplied }) {
  if (filtersApplied) {
    return []
  }
  const nationRoles = (user?.roles ?? []).filter((r) =>
    Object.hasOwn(NATION_ROLE_MAP, r)
  )
  return nationRoles.length === 1 ? [NATION_ROLE_MAP[nationRoles[0]]] : []
}

/**
 * The Applications list's checkbox filters (see checkbox-filters.js for the
 * descriptor shape). Their order is the order of the params in links and of
 * the active-filter chips; index.njk places each section on the page.
 */
export const CHECKBOX_FILTERS = [
  {
    // RA-299: "Applicant type", formerly "Type"; the `typeId=` param is kept.
    key: 'type',
    param: 'typeId',
    title: 'Applicant type',
    options: TYPE_FILTER_OPTIONS,
    toRequest: (values) => ({
      wasteProcessingTypes: wasteProcessingTypesFor(values)
    })
  },
  {
    // RA-863. The union of the ticked options' typeIds (see
    // APPLICATION_TYPE_FILTER_OPTIONS).
    key: 'applicationType',
    title: 'Application type',
    options: APPLICATION_TYPE_FILTER_OPTIONS,
    toRequest: (values) => ({
      typeIds: [
        ...new Set(
          values.flatMap((v) => APPLICATION_TYPE_OPTION_BY_VALUE.get(v).typeIds)
        )
      ]
    })
  },
  {
    // Status is a UI grouping over backend state ids: "Updated", "Duly made"
    // and "Refused" each expand to two ids.
    key: 'status',
    title: 'Status',
    options: STATUS_FILTER_OPTIONS,
    toRequest: (values) => ({
      stateIds: [
        ...new Set(
          values.flatMap((v) => STATUS_OPTION_BY_VALUE.get(v).stateIds)
        )
      ]
    })
  },
  {
    // RA-324 phase-2. The shared NATION_OPTIONS (RA-526), whose values are
    // NATION_ROLE_MAP's nations, with the RA-125 role-based default.
    key: 'nation',
    title: 'Nation',
    options: NATION_OPTIONS,
    defaultValues: defaultNations,
    toRequest: (values) => ({ nations: values })
  },
  {
    // Lower-cased, so `?material=Plastic&material=plastic` is one chip.
    // RA-299 AC05. The values are UI filter values (e.g. the split
    // 'glass-remelt' / 'glass-other'), sent as the real backend tokens.
    key: 'material',
    title: 'Material',
    options: MATERIAL_FILTER_OPTIONS,
    normalise: (value) => value.toLowerCase(),
    toRequest: (values) => ({ materials: toBackendMaterialTokens(values) })
  }
]
