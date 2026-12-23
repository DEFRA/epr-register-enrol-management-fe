# Work item framework (frontend)

The frontend mirrors the backend's work item framework so that adding a new
work item type means creating one module — no changes to core code beyond
listing the module in `src/server/work-items/modules.js`.

## Building blocks

Defined in `src/server/work-items/`:

| File                                | Purpose                                                                                                                                                                                                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/registry.js`                  | In-memory registry of work item types: `registerWorkItemType`, `getWorkItemType`, `getWorkItemTypes`, `clearWorkItemRegistry`.                                                                                                                                                                                       |
| `core/module.js`                    | `assertValidWorkItemModule(mod)` — boot-time validation of a module's shape.                                                                                                                                                                                                                                         |
| `core/plugin.js`                    | `workItemsPlugin(modules)` — Hapi plugin that registers each module with the server.                                                                                                                                                                                                                                 |
| `core/engine.js`                    | `projectWorkItem(type, workItem)` and `canApplyAction(type, workItem, actionId)` — pure helpers that mirror the backend task & state engine for use in handlers and templates.                                                                                                                                       |
| `core/service.js`                   | `createWorkItemActionsService()` — framework-level service object that wraps the backend's task-completion and action endpoints with intent-named methods (`completeTask`, `applyAction`) and a result shape Hapi handlers can switch on.                                                                            |
| `core/ensure-assessment-started.js` | `ensureAssessmentStarted({ workItem, user })` — RA-595. Before a submit the backend only accepts once a case is started: if the item sits in its type's `startsOnSelfAssign` `fromStateId`, assign the caller (only if unassigned), then apply that transition. No-op in any other state. Reports which step failed. |
| `modules.js`                        | The list of modules wired into the application. **The only file that changes when adding a type.**                                                                                                                                                                                                                   |

The plugin is mounted in `src/server/plugins/router.js` and runs once during
`createServer()`.

## Module contract

A work item module is a plain object exporting:

```js
export const myTypeModule = {
  type: {
    id: 'my-type', // unique stable id
    displayName: 'My type',
    // Optional (RA-681): the request type label for one work item, worked
    // out from its payload (e.g. "Update approved ORS" / "Update registered
    // ORS" from an ORS's `selected` flag). Return null to use
    // `displayName`. The card, case header, Related change applications,
    // Duly make page and audit log show it (see
    // `core/request-type-label.js`). A related row carries no payload, only
    // its site's `selected` flag, so there the hook gets
    // `{ site: { selected } }` and can read nothing else.
    describeRequestType(payload) {
      return null
    },
    initialState: { id: 'submitted', displayName: 'Submitted' },
    states: [
      { id: 'submitted', displayName: 'Submitted' },
      { id: 'approved', displayName: 'Approved', isTerminal: true },
      { id: 'rejected', displayName: 'Rejected', isTerminal: true }
    ],
    // Tasks required while the work item is in <stateId>. Return [] for
    // states with nothing to do. May be computed from data.
    getTasksForState(stateId) {
      switch (stateId) {
        case 'submitted':
          return [
            { id: 'check-eligibility', displayName: 'Check eligibility' },
            { id: 'verify-documents', displayName: 'Verify documents' }
          ]
        default:
          return []
      }
    },
    // Allowed state changes, exposed as named actions. The engine blocks
    // any action whose `requiresAllTasksComplete` is unset/`true` while
    // tasks for the from-state are outstanding. Set it to `false` for
    // actions that should always be available (e.g. "withdraw").
    //
    // `callerInvocable: false` (RA-372) mirrors the backend flag of the
    // same name: the transition exists, but the SERVER decides when to
    // apply it, so it is never offered as a caller-chosen action.
    // `projectWorkItem` filters those out of `availableActions`, and
    // `canApplyAction` reports `not-caller-invocable`. Use it when
    // several transitions share a `fromStateId` and something other than
    // the caller picks between them — letting the caller choose would let
    // them choose the destination state. Such a transition needs a
    // type-specific route hitting the backend's dedicated endpoint (see
    // `re-accreditation/continue-review/`), not the generic
    // `/work-items/{id}/actions/{actionId}` route. Omitting the flag
    // means invocable, matching the backend default.
    //
    // ⚠ This flag is a UI-correctness control, NOT a security control for
    // the GENERIC action route, and must not be audited as one. Nothing on
    // the request path of a forged
    // `POST /work-items/{id}/actions/{actionId}` consults it: that route
    // goes straight through `core/service.js` to the backend. The one
    // carve-out is by id prefix, not by this flag: the route refuses the
    // withdraw (RA-317), query and resume (RA-000) categories itself, and
    // requires a lower-case kebab `actionId` so case cannot dodge that
    // (the id rules are in `routes/work-items/generic-route-action-ids.js`;
    // the route's params validation in `routes/work-items/index.js` enforces
    // the kebab shape). For every other id
    // the BFF is not a second enforcement layer — the backend's own guard,
    // checked against each work item's frozen template snapshot, is the
    // only thing rejecting a non-caller-invocable action, and it is what
    // any threat model should rely on. What the flag buys is that the
    // frontend never RENDERS an affordance the backend would refuse.
    //
    // The declared `approve` transition is read by
    // `core/standard-lifecycle/decision/eligibility.js` to gate the decision CTA.
    // That does not make the BFF authoritative either: management-be only
    // approves via its `/decision` endpoint, which applies the same rule
    // server-side and rejects a forged POST regardless. Frontend gate for
    // the affordance, backend gate for the action — the same division as
    // above.
    transitions: [
      {
        actionId: 'approve',
        displayName: 'Approve',
        fromStateId: 'submitted',
        toStateId: 'approved'
      },
      {
        actionId: 'reject',
        displayName: 'Reject',
        fromStateId: 'submitted',
        toStateId: 'rejected'
      },
      {
        actionId: 'withdraw',
        displayName: 'Withdraw',
        fromStateId: 'submitted',
        toStateId: 'rejected',
        requiresAllTasksComplete: false
      }
    ]
  },

  // Hapi plugin-style register; receives the already-built server.
  // Mount routes under /work-items/<type-id>/... to stay isolated.
  async register(server) {
    server.route({
      method: 'GET',
      path: '/work-items/my-type',
      handler: () => ({ ok: true })
    })
  }
}
```

## Adding a new work item type

1. Create `src/server/work-items/<type-id>/module.js` exporting the contract
   above. Co-locate templates, controllers and helpers under the same folder:

   ```
   src/server/work-items/my-type/
     module.js
     controllers/
     templates/
     helpers/
   ```

2. Add it to `src/server/work-items/modules.js`:

   ```js
   import { myTypeModule } from './my-type/module.js'
   export const workItemModules = [myTypeModule]
   ```

That is the complete list of changes required outside the new module folder,
except that a type to be listed in the Application type filter also needs an
option entry (see below).

A type that follows the shared Standard workflow (RA-739) takes its
`initialState`, `states` and `transitions` from
`src/server/work-items/core/standard-workflow.js`, mirroring management-be's
`StandardWorkflow`. A type may declare a `category` (`in-year-change`, see
`core/categories.js`), which only sets the Applications list card's class
modifier. It does not make the type filterable: to appear in the Application
type filter, a type's id must be added to an option's `typeIds` in
`APPLICATION_TYPE_FILTER_OPTIONS` (`src/server/routes/work-items/list-filters.js`,
RA-863). Everything else a type shows differently comes from its own hooks,
never from a check on its category:

- `buildCaseHeader({ header, workItem, assignment })` builds the case header
  from the fields every header shares. The ORS cases' (add-ORS and ORS
  update) build theirs with the shared `routes/work-items/ors-case-header.js`:
  the site name and ORS id as the title and two rows of four meta items
  (RA-495). Every type's header, whoever builds it, has the submission
  reference (`payload.submissionReference`) as its caption under the
  breadcrumb, labelled `Submission reference SUB-…` as on the action pages,
  from the shared fields (RA-936); a work item stored before
  RA-739 has none, so no caption. No case header shows the
  site's location, which every ORS Application summary has, or Submitted by
  and Submitted on, so every header keeps to two rows (user, 2026-12-09).
  Every work item page builds its header from a work item passed
  through `decorateForCaseHeader` (`routes/work-items/case-header.js`), so
  the type's header shows on every tab.
- `hasAccreditation(payload)` says whether a case has an accreditation to
  summarise (by default it does). It is false for an add-ORS
  registration-only change (RA-769), a New registered ORS (RA-797) and an
  update of a registered ORS (RA-932, `site.selected` false). Its
  Accreditation summary tab and the Related change applications tab's
  Accreditation block then show the registration-only text without asking
  the backend.
- `caseTabs` lists the tab keys the type's case has (by default all four).
  Add-ORS has Application summary, Accreditation summary, Related
  change requests and Application history (RA-495). Accreditation summary
  (RA-769) shows the accreditation as it stands today, read live through
  management-be's `GET /work-items/{id}/accreditation-summary`
  (`accreditation-summary.controller.js`): the accreditation details, then PRN
  tonnage, PRN authorisers (`Name (email)`), Authority to issue (names only,
  from the same list), the sampling and inspection plan (download links) and
  the business plan, then for an exporter the Broadly Equivalent Standards
  (BES) row (each site's name, country and evidence links) and the
  Overseas Reprocessing Site (ORS) row: one `details` section per site,
  collapsed, whose summary always shows the ORS ID as its number and the name,
  and the condensed address only when the site's name repeats in the list
  (`overseasSiteList` with `siteNumber`, shared with re-accreditation, whose
  `buildOverseasSites` decides this). Each expands to its active interim sites, as re-accreditation does
  ("Interim sites (n)", each collapsed), and nothing for a site with none. The row
  has no `NEW:` marker and no "Registered, now seeking accreditation" detail; when there is no accreditation to
  show, or it cannot be read, the tab says so under the heading and keeps the
  case header and tabs. Related change requests (RA-770,
  `related-requests.controller.js`, labelled "Related change applications (n)" on
  every add-ORS tab from the work item's `payload.submissionSize`)
  shows an "Accreditation" block (Accreditation number, Accreditation status,
  start date and year, from the same read as Accreditation summary), then
  "Related change applications (n)": every request in the same submission from
  management-be's `GET /work-items/{id}/related-work-items?page=`, ten to a page
  (`govukPagination` only past ten), this request first, its reference in bold
  and not a link, each other row's reference (column "Application reference",
  every type) linking to its own case above the
  site name. Its
  Additional information and Recycling operations pages are not found, and a
  type without the Accreditation summary or Related change requests tab gets
  not found for those. Each clean file links to
  `/work-items/{id}/accreditation-summary/files/{fileId}/download`
  (`accreditation-summary-download.controller.js`), which reads the summary
  afresh and serves only a file in it: 404 for a file not in it, an unknown
  case or one without the tab, 502 when the work item lookup fails, 503 when
  the live read fails, 422 when the file is not clean, 404 when S3 fails. The S3 key and bucket come from that
  read and are never rendered. The payload-based
  `/work-items/{id}/files/{fileId}/download` is unchanged (both share
  `serveFile`).
- `describeCardSite(payload)` gives the card a site line in place of the
  registration number (both ORS types use `core/ors-card-site.js`), and `cardAlwaysShowsSubmittedOn` keeps "Submitted on"
  on the card in every state.
  RA-499: `cardAlwaysShowsRequestCount` shows "(1 request)" for a
  single-request submission (other types show a count only above 1), and
  `cardHidesRegistrationNumber` drops the registration number line for a type
  with no site that, like the ORS cards, shows none (the tonnage band upgrade).

A type may also supply `buildApplicationSummary({ workItem })`, the view
model for its Application summary; the detail controller uses it in place of
re-accreditation's `buildApplicationSummary` and passes it to the template as
`applicationSummary`. Add-ORS builds its summary from `payload.site`
(`routes/add-overseas-site/application-summary.js`), with the site and
interim site rows shared with the ORS update
(`routes/work-items/ors-summary-rows.js`). Its detail template extends the
ORS detail layout (`work-items/ors-detail-layout.njk`, shared with the ORS
update), which extends `standard-lifecycle/detail.njk` (see below) and overrides the
`applicationSummary` block with the site summary and interim sites, so it
keeps the tabs, banners, assignment panel and lifecycle CTAs; it draws the
actions card only when there is a lifecycle step or an outcome to show. Both
templates import their summary macros from
`work-items/summary-macros.njk`. The file download route also finds BES
files under `payload.site.besEvidence.files`.
An interim site the add (or a New approved ORS) brings shows Site number "-"
until it is Granted, then the number the operator journey's grant gave it,
which management-be stamps on its `payload.site.interimSiteChanges` `add`
entry as `interimSiteNumber` at confirm contact (`grantedSiteNumber`).
`add-overseas-site/module.js` is the example.

RA-681. The ORS update type (`update-overseas-site/module.js`) labels each
item from its site's `selected` with `describeRequestType`: "Update registered
ORS" when it is false, and otherwise "Update approved ORS". A missing flag
means approved (RA-683): the label, the Application summary, the case header
and (RA-932, through `hasAccreditation`) the Accreditation summary and Related
change applications tabs all read it so, as management-be does. Add-ORS is
always "Add registered ORS to accreditation".

RA-659. The New registered ORS type (`add-new-overseas-site/module.js`,
management-be's `add-new-overseas-site`) labels each item "New registered
ORS", or "New approved ORS" when its site's `selected` is true (RA-667).
Its card is the ORS card; its header is the ORS case header (the submission
reference caption, RA-936) with the Registration number and "-" for
the charge and payment date
(a New approved ORS has the Accreditation number and its own charge and
payment date). Its tabs are the four ORS tabs (RA-797): the Application summary
lists the requested details only (`routes/add-new-overseas-site/application-summary.js`,
headed "Application details" (RA-932), no previous details), and the Accreditation summary shows
only the registration-only text (`hasAccreditation` false, so management-be is
not asked). It is never charged and belongs to no accreditation, so Duly make
asks for no payment date; a grant takes effect from the grant date
(management-be pushes the date contact is confirmed). Its contact-confirmed
banners name what happened to the site (provisional copy).

### Standard lifecycle pages (RA-495)

The Duly make, Make determination, Confirm applicant contact and Change valid
from date pages, their eligibility checks, the detail page's lifecycle CTAs and
the pending-contact banner are shared by every type on the Standard workflow
(`src/server/work-items/core/standard-lifecycle/`). A type opts in by declaring
`standardLifecycle` on its type and mounting the routes from its module:

```js
export const myType = {
  // …the Standard workflow's states and transitions…
  standardLifecycle: {
    // Optional: the raw charge (pence) and payment reference the Duly make
    // page shows. The page formats them and says "Not provided" for a gap.
    // A type that is never charged (an ORS update) leaves it out. It does
    // not decide whether a payment date is taken: management-be's
    // `takesPaymentDate` does (see below).
    readPaymentDetails: (workItem) => ({ chargePence, paymentReference }),
    // Optional: the management-be calls. Each defaults to the type-less
    // Standard-lifecycle endpoint (`POST /work-items/{id}/duly-make`,
    // `/decision`, `/confirm-contact`, `/change-valid-from`).
    backend: { dulyMake, recordDecision, confirmContact, changeValidFrom },
    // Optional: the "Applicant contacted" success banner by outcome, each
    // `{ title, text }`. An outcome left out keeps the default copy
    // ("…and their accreditation is granted." / "…and their accreditation
    // is refused.", RA-932). Every in-year change type supplies its own.
    contactConfirmedBanners: { approved, rejected },
    // Optional: when true, an approval must name a valid from date within the
    // work item's accreditation year (`payload.accreditationYear`, 1 January
    // to 31 December inclusive; RA-795), and it can be corrected on the Change
    // valid from date page (RA-800).
    effectiveDate: true,
    // Optional (RA-813): what that date is called, "Valid from date" by
    // default. The Make determination page, its errors, the change link and
    // page and the history rows all use it. RA-812: the ORS withdrawal's is
    // "Valid to date".
    effectiveDateLabel: 'Valid to date',
    // Optional (RA-812 AC09): when true choosing Refused clears a typed date
    // in the browser (`src/client/javascripts/decision-form.js`), and a
    // refusal re-rendered with errors shows the date boxes empty. Default
    // false.
    clearDateOnRefusal: true,
    // Optional (RA-812, the RA-795 design): the persistent pending-contact
    // banner by outcome, each `{ title, text }`. An outcome left out keeps
    // "Application approved" / "Application refused". RA-948: `text` is only
    // the opening clause ("Contact the applicant to tell them that their
    // application has been approved"), with no full stop: the banner goes on
    // " and then confirm that you've contacted them.", those last words a
    // link to the Confirm applicant contact page (`confirmContactBanner` in
    // `standard-lifecycle/lifecycle.js`).
    pendingContactBanners: { approved, rejected },
    // Optional (RA-812, RA-932 section 4): when true a granted case shows the
    // Application approval section at the top of its Application summary
    // (`standard-lifecycle/approval-summary.njk`, included by
    // `work-items/ors-detail-layout.njk`: Status "Granted", Approved by,
    // and, only for a work item with `effectiveDate`, the date under its
    // `effectiveDateLabel`). A type that shows that date under Application
    // details hides it once the section shows. Default false; every in-year
    // change sets it, re-accreditation does not (it has its "Accreditation
    // issued" panel). The retired `requestPresentation` is refused.
    // (RA-932: every type's pending-contact and "Updated" banners show
    // "Application reference: {applicationReference}", then (RA-936)
    // "Submission reference: {submissionReference}" when the work item has
    // one; the Duly make, Make determination, Confirm applicant contact and
    // Change valid from date pages are captioned "Application reference
    // {applicationReference}", then (RA-936 B1) "Submission reference
    // {submissionReference}" on the line under it when the work item has one.)
    approvalSummary: true
    // No payment-date setting (RA-659 / RA-893): management-be's
    // `takesPaymentDate` on `GET /work-items/{id}/duly-make` decides, true
    // only when the work item itself has a charge above 0. Otherwise the Duly
    // make page shows the charge and payment reference as "-", asks for no
    // payment date and sends management-be none (management-be refuses one).
    // When that read fails the page shows an error rather than guess.
  }
}

export const myTypeModule = {
  type: myType,
  async register(server) {
    registerModuleDetailTemplates(myType.id, {
      v1: STANDARD_LIFECYCLE_DETAIL_TEMPLATE // or a template extending it
    })
    server.route(buildStandardLifecycleRoutes(myType.id))
  }
}
```

The pages live at
`/work-items/{typeId}/{id}/duly-make|decision|confirm-contact|change-valid-from`
and refuse a work item of any other type. The "Change valid from date" link
leads the assignment panel's links while an approval awaits applicant contact
and has a valid from date (inert for a read-only user). The link and the page
share one gate (`change-valid-from/eligibility.js`). Saving needs a reason (200
words at most), changes neither the status nor the due date, and sends nothing
to the operator: Confirm applicant contact sends the stored date. Make
determination is gated on the item's state, and whilst a query is open (RA-884)
on its `originStateId`: a `queried` item is decidable once its origin is a
decision entry state (so not before duly making), and the page then shows an
open-query banner. An `updated` item is accepted by the decision route (its
origin must be one management-be decides from), so a submit racing the
operator's reply is not bounced, but the detail page offers Continue review
alone there (`canOfferLogDecision` in `decision/eligibility.js`). A Duly make
or Make determination page that refuses an item redirects to the detail page
with a red banner saying why, and so does Change valid from date, except
(RA-932 section 4) where browser Back after completing a step reaches it, because
the detail page already says where the item is: Make determination for an item
awaiting applicant contact, Duly make for an item already duly made
(`hasBeenDulyMade` in `states.js`, which reads a queried or updated item's
`originStateId`), and Change valid from date for a granted item. Confirm
applicant contact never shows one. Their copy,
status labels and badges
are the same for every type. The detail controller layers the CTA flags on
through `routes/work-items/standard-lifecycle-view-model.js`, and the
`standard-lifecycle/detail.njk` template renders them; a type's own detail
template extends it (re-accreditation's adds Continue review in the
`lifecycleActionsExtra` block; add-ORS puts its Query link in the link row under
the lifecycle buttons with the `lifecycleActionLinks` block). A type with no
generic actions sets
`{% set lifecycleHidesGenericActions = true %}` at its template's top level,
so the generic actions list and its "No actions" line never render under the
lifecycle CTAs. Re-accreditation opts in with its own type-scoped
management-be endpoints (`re-accreditation/lifecycle-backend.js`, built with
`buildLifecycleBackend(typeSegment)` from `core/standard-lifecycle/lifecycle.js`)
and keeps its existing URLs, mounting the pages with
`buildStandardLifecycleRoutes(RE_ACCREDITATION_TYPE_ID)` like any other type.
The shared pages' unit tests live beside them in
`core/standard-lifecycle/` and run against re-accreditation. Add-ORS
opts in with the type-less endpoints, the site's own charge and
`effectiveDate`, mounts all four pages and hides the
generic actions.
An add-ORS approval mints nothing: the site joins an accreditation that
already exists, so the approval banner has no accreditation ID. For the
same reason it supplies its own `contactConfirmedBanners` (the site has, or
has not, been added to the accreditation; provisional copy).

### ORS withdrawal (RA-813)

`withdraw-overseas-site/module.js` ("Withdraw approved ORS") is add-ORS's card and
tabs over management-be's `withdraw-overseas-site` type. Its header
(`routes/withdraw-overseas-site/case-header.js`) is the update-ORS layout
with "-" for the charge and payment date, as for every uncharged type. As
for the ORS update its charge is 0, so management-be's `takesPaymentDate` is
false and Duly make shows "-" for the charge and payment reference and takes
no payment date (RA-813 AC4); the
SLA clock starts when it is duly made. An approval takes the effective
date the ORS leaves the accreditation (`effectiveDate: true`), called
"Valid to date" throughout (`effectiveDateLabel`, RA-812). As for every
type, the decision returns to the detail page (RA-932 section 4; RA-812's
straight-to-Confirm-contact approval is gone, and its retired
`confirmContactAfterApproval` flag is refused at boot), whose Confirm applicant
contact button is the way on and where "Change valid to date" corrects the
date until contact is confirmed. Its pending-contact banners are the default
"Application approved" / "Application refused" with the Application
reference, as every type's (RA-932). Once granted, as every in-year change (RA-932 section 4,
`approvalSummary`), the Application approval section leads its Application
summary, here with the Valid to date. Awaiting contact, the summary shows the
date as `valid-to` (`app-detail-row-valid-to`) instead; once granted that
row goes. The one-time "Applicant contacted" banner says the site "has been
withdrawn from their accreditation" (RA-932). Its Application
summary (`routes/withdraw-overseas-site/application-summary.js` and
`detail-v1.njk`) shows the ORS and its interim sites read-only, with an inset
saying approval removes them all (shown only when the ORS has interim sites),
and each interim site's short address when two share a name. There is no
Query action.

### ORS update (RA-767 / RA-782)

RA-683. An update of a **registered** ORS (`payload.site.selected` false) has a
different summary and header from the approved one described below. Its intro
names the registered ORS; it compares the country, coordinates, state or region,
postcode and recycling operations as well as the editable details; and it has no
rejected loads row, BES evidence or interim site sections. Its case header shows
the registration number in place of the accreditation number. Its Accreditation
summary and Related change applications tabs show the registration-only text,
as a New registered ORS's do (RA-932: `hasAccreditation` false).

`update-overseas-site/module.js` ("Update ORS") is add-ORS's
card, tabs and header (`routes/update-overseas-site/case-header.js`: the
shared ORS case header plus the application reference, with "-" for the
charge and payment date, the `NO_PAYMENT` marker its Duly
make page also shows) over management-be's `update-overseas-site` type.
Its Application summary (`routes/update-overseas-site/application-summary.js`
and `detail-v1.njk`) compares the ORS's details, Current version against
Requested change, from `payload.site.previous` and `proposed` (the locked
details from `payload.site` on both sides), each changed row tagged
"Changed". The operator backend omits null fields, so a detail missing from
`previous` or `proposed` is empty (cleared), never the site's current value;
the site's own show only when the whole object is missing. RA-935: recycling
operations, Basel codes and conditions of export that an update adds to an
approved ORS that held none are read from `proposed` (against `previous`), so
they show as changed from blank. Then the ORS's BES
files and the ones the update adds (`payload.site.addedBesEvidence`, with the
"NEW: " prefix, downloadable through the payload download route); then one
collapsible section per interim site from `interimSites` (the shared
`buildInterimSites`) and `interimSiteChanges`: "New interim site",
"Removed", "Changed" (compared, open) or "No changes" (closed); a change with
no interim site id is not shown. It shares with add-ORS, outside either
type's folder, the row definitions and interim site details
(`routes/work-items/ors-summary-rows.js`), the case header
(`routes/work-items/ors-case-header.js`), the card site line
(`core/ors-card-site.js`) and the detail layout
(`work-items/ors-detail-layout.njk`). Its lifecycle
takes no payment date (its charge is 0, so management-be's
`takesPaymentDate` is false; it has no `readPaymentDetails`)
and no valid from date (`effectiveDate: false`): a change to an ORS changes
neither its status nor when it was accredited from.

### Tonnage band upgrade (RA-499 / RA-838)

`upgrade-tonnage-band/module.js` ("Upgrade tonnage") is management-be's
`upgrade-tonnage-band` type (RA-497): one request per submission, no site.
Its card has the in-year change modifier, "(1 request)" after the submission
reference, and, as an ORS card, no registration or accreditation number
(with no site, it has no site line either); the Application type filter's
existing `tonnage-band-upgrade` option finds it. Its header
(`routes/upgrade-tonnage-band/case-header.js`) is titled with the
organisation and its number (there is no site), with the ORS header's meta
items in the ORS header's places (accreditation number, then material, as
every type's header orders them) and the charge from the
top-level `payload.chargePence`; no Submitted date, so it keeps to two rows.
Its tabs are the ORS types' (Application summary, Accreditation
summary, Related change applications, Application history): the design's
"Request summary" and "Related request" keep the existing names. Its
Application summary (`application-summary.js`, `detail-v1.njk`) is the
design's "Requested" table, headed "Application details" (RA-932): one
Detail | Previous | Requested row, "Tonnage
band", from `payload.tonnageBand.fromBand` / `toBand` (labelled by the shared
`tonnageBandLabel`), with no "Changed" tag (RA-497). The Related tab lists the request
itself, with no site line (RA-497). Its lifecycle reads the charge and payment reference
from the top of the payload, so Duly make asks for a payment date when
management-be says it is charged; no valid from date (`effectiveDate:
false`); no Query (it is not in `ORS_QUERY_TYPE_IDS`); the default
"Application approved/refused" pending-contact banners with the Application
reference (RA-932), and "Applicant contacted" once the applicant is
contacted (RA-932). Once granted, the Application approval section has no
date row.

## Cross-type list

The cross-type work item list lives outside any module — it shows every
submitted item regardless of type and is mounted at `/work-items` by
`src/server/routes/work-items/`. It calls `getWorkItems()` in
`src/server/common/helpers/backend-api/backend-api.js` and decorates each row
with its request type label (`core/request-type-label.js`): the registered
type's `describeRequestType` for the item's payload, or its display name
(falling back to the raw id if no module is registered for that type).

The page supports filter, search and pagination (RA-93):

- Applicant type filter (RA-324, relabelled by RA-299) — param `typeId`;
  checkboxes Reprocessor (`re-accreditation`) and Exporter (`exporter`). Sent
  to management-be as `wasteProcessingTypes` only when exactly one is ticked;
  both or neither means either applicant type (see `list-filters.js`).
- Application type filter (RA-299, flattened by RA-863) — one flat list of
  checkboxes, in order: Re-accreditation, New ORS, Update ORS, Withdraw ORS,
  Upgrade tonnage. The ticked options are OR'd and sent as the union of
  their `typeIds` (see `list-filters.js`). Types with no work item type yet
  (Accreditation, Registration application, Payment of annual registration
  fee) are not offered until each is built; their old values in URLs or the
  session are ignored. Upgrade tonnage (value `tonnage-band-upgrade`) lists
  the `upgrade-tonnage-band` work items.
- Application reference search (RA-863) — param `applicationReference`; a
  text box labelled "Application or submission reference" (no hint) in its
  own section, headed "Application reference", directly below Application
  type. The trimmed text is sent to management-be, which lists the work items
  whose application reference (`IYC-ORS-…`, `AP…`) or submission reference
  (`SUB-…`) contains it, in any case, so a full submission reference lists
  every per-site item of a split submission. Blank or repeated values mean no
  filter. Its chip is the entered text, and removing it resets to page 1.
  Saved in the session, kept in pagination and cleared by Clear all; ANDs
  with the other filters.
- Organisation search (RA-324) — param `organisation`; a text box matched by
  management-be as part of the organisation name or ReEx organisation id.
- State filter — checkbox per state surfaced by any registered module.
- Free-text search — matched on work item id and submitter.
- Pagination — `govuk-pagination`, default page size of 20.

All filters are submitted via plain GET (`<form method="get">` plus anchor
links for page navigation), so the page works with no JavaScript in the
browser. Unknown filter values are silently dropped at the controller so
bookmarked URLs from before a module was removed still render.

Each filter sits in a collapsible section that opens when it has a value. A
checkbox or radio section shows "(N selected)" after its heading; a text-box
section (Application reference, Organisation) shows "(filtered)".

## Conventions

- A module **must not** import from another module's folder. Shared concerns
  belong in `src/server/work-items/core/` or in `src/server/common/`.
- Mount routes under `/work-items/<type-id>` to avoid clashes.
- Keep `type` declarative — no I/O from inside `getTasksForState` other than
  cheap pure logic. Side effects belong in route handlers / service objects.
- All form submissions go through service objects. Use
  `createWorkItemActionsService()` for task completion / state changes;
  module-specific services should follow the same factory + result-object
  pattern so handlers can switch on outcome without parsing HTTP.
- `clearWorkItemRegistry` is intended for tests and for the plugin itself,
  which calls it at the start of every registration so repeated `createServer()`
  calls in tests do not accumulate stale types.

## Detail view & template versioning (RA-94)

The detail view at `/work-items/{id}` is a generic page mounted by
`src/server/routes/work-items/` that renders **any** work item, regardless
of type, by reading the projection returned by the backend. The same
controller handles three operations:

| Method | Route                                      | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/work-items/{id}`                         | Render the detail view: envelope summary, current task list and available actions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `POST` | `/work-items/{id}/tasks/{taskId}/complete` | Mark a task complete, then PRG-redirect back to the detail view. On engine failure, re-renders in place with a notification banner.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `POST` | `/work-items/{id}/actions/{actionId}`      | Apply a named action (e.g. `approve`, `reject`), then PRG-redirect. Same in-place error rendering. An `actionId` that is not lower-case kebab is rejected with the 400 error page and an Error log. A `withdraw`/`withdraw-*`, `query`/`query-*` or `resume`/`resume-*` id is rejected with 409 "This action is not available." and an Error log, without calling the backend: withdraw and resume are operator actions, and a query is applied only through `POST /work-items/{id}/query` (RA-317, RA-000). Every other id is forwarded and the backend's guard decides. |

POST handlers go through `createWorkItemActionsService()`, which wraps the
backend HTTP calls and returns a typed result the controller switches on
(`{ ok: true, workItem }`, `{ ok: false, reason: 'not-allowed', status,
message }`, `{ ok: false, reason: 'invalid', status, message }`, etc.).
The generic detail template lives at
`src/server/routes/work-items/detail.njk` and uses **only** GOV.UK Design
System macros — no JavaScript — so the page works in the same way the rest
of the service does.

### Template versioning

Each work item carries a `templateVersion` from the backend. The frontend
keeps an in-memory registry mapping `(typeId, version)` to a Nunjucks
template path:

```js
import {
  registerDetailTemplate,
  registerModuleDetailTemplates
} from '#/server/work-items/core/templates.js'

// One at a time:
registerDetailTemplate('re-accreditation', 'v1', 're-accreditation/detail-v1')

// Or batched at module register time:
registerModuleDetailTemplates('re-accreditation', {
  v1: 're-accreditation/detail-v1',
  v2: 're-accreditation/detail-v2'
})
```

`resolveDetailTemplate(typeId, version)` is what the controller calls; it
returns the registered template if present, otherwise falls back to the
generic `'work-items/detail'`. Template paths are relative to
`src/server/routes/`, matching the Nunjucks `relativeTo` config.

When a module ships v2 of its template, it leaves the v1 entry in place so
historical work items continue to be rendered by the template they were
registered against. The audit history therefore stays accurate even as the
module's templates evolve.

**What that guarantee does and does not cover (RA-295).** Version pinning
binds a work item to a template _path_, not to a frozen snapshot of that
file's contents. Editing `detail-v1.njk` in place changes how every item
registered against v1 renders, including historical ones.

That distinction is deliberate, and the rule is:

- **Changing what the page ASSERTS about a work item — states, transitions,
  per-state tasks, or the meaning of a field — requires a `templateVersion`
  bump and a new template file.** Historical items must keep rendering the
  rules they were actually assessed under; silently restating an old
  decision under new rules would make the audit trail lie.
- **Changing only how the same facts are PRESENTED — layout, wording,
  ordering, styling — is edited in place and applies to every version.**
  RA-295 is this case: it rebuilt the page around the case header, tabs and
  a single-page application summary without altering a single state,
  transition or task. Forking nine identical templates to hold nine
  identical presentations would guarantee they drift apart.

So "renders exactly as it was assessed" is a guarantee about the assessment
rules, not a pixel-level guarantee about the markup. If you find yourself
unsure which side of the line a change falls on, it is almost certainly the
first: bump the version.

### Wiring into a module

A module that wants its own detail template registers the template paths in
its `register(server)` function:

```js
async register(server) {
  registerModuleDetailTemplates('my-type', {
    v1: 'my-type/detail-v1'
  })
  server.route({ /* ...module routes... */ })
}
```

The plugin clears the registry at each `createServer()` so tests stay
hermetic — modules re-register on every server boot.

## Assignment (RA-95)

The list and detail pages support assignment of work items to a user.
Two roles drive what a user can do:

- `assign` — sees an assignee picker on the detail page and can re-assign
  or unassign any work item.
- `standard` — sees a single "Take this work item" button on the detail
  page when the item is unassigned. Cannot re-assign other people's work.

The frontend is a BFF: every request to the backend forwards the signed-in
user's id, name and roles via these headers (set by
`buildHeaders` in `backend-api.js`):

| Header             | Value                                            |
| ------------------ | ------------------------------------------------ |
| `x-cdp-user-id`    | `request.auth.credentials.id`                    |
| `x-cdp-user-name`  | `request.auth.credentials.name`                  |
| `x-cdp-user-roles` | `request.auth.credentials.roles` joined with `,` |

The backend turns those into claims and enforces the role rules
server-side; the BFF UI affordances are a UX convenience only.

### Assignable users directory

`src/server/work-items/core/assignees.js` exposes `getAssignableUsers()`
and `findAssignableUser(id)`. For the PoC this re-uses the stub-auth
`STUB_USERS` list so the picker, the form values and the user that signs
in via the stub login all share the same ids. A real deployment will
replace this with an Entra ID directory lookup.

The directory is gated on `auth.stubEnabled`: when stub auth is disabled
(any environment using real OAuth) `getAssignableUsers()` returns an
empty array and `findAssignableUser()` returns `null` for every id, so
the PoC stub identities cannot leak into a production environment via
the assign UI. Returned arrays are fresh per call and the per-user
entries are frozen, so callers can sort/filter the result without
affecting other callers and accidental property writes throw in strict
mode.

### List filters

The list page exposes an "Assignment" filter with four mutually-exclusive
modes (radio buttons), encoded into `assigneeMode`:

| Mode            | Backend translation                                 |
| --------------- | --------------------------------------------------- |
| `any` (default) | no filter                                           |
| `mine`          | `assigneeId=<currentUserId>`                        |
| `unassigned`    | `unassigned=true`                                   |
| `user`          | `assigneeId=<assigneeUserId>` (revealed `<select>`) |

### Detail actions

RA-323: every caseworker holds the same role — there is no permission
tiering. Both routes below are gated only on `requireStandard`
(authenticated caseworker), and the backend imposes no further role check.

| Route                            | Authorization                 |
| -------------------------------- | ----------------------------- |
| `POST /work-items/{id}/assign`   | Any authenticated caseworker. |
| `POST /work-items/{id}/unassign` | Any authenticated caseworker. |

The assign controller resolves the snapshot display name from the
assignable-users directory so the backend always receives a canonical
`assigneeName` even when the form omitted it.

## Notes (RA-96)

The detail page renders the framework-level **notes** an assessor has
attached to the work item, plus a single-textarea form for adding a new
one. Notes are an append-only audit narrative — there is no edit or
delete UI by design.

### Wiring

| Layer                                                              | What it does                                                                                                                                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend-api.js` `addWorkItemNote({ workItemId, text, user })`     | POSTs `{ text }` to `/work-items/{id}/notes` with the user-\* headers.                                                                                                             |
| `core/service.js` `service.addNote({ workItemId, text, user })`    | Validates locally for blank text (so we don't round-trip an obviously-bad request), trims, calls the API client, returns the framework's standard `{ ok, reason, message }` shape. |
| `routes/work-items/detail.controller.js` `makeAddNoteController()` | Wired at `POST /work-items/{id}/notes`. PRG-redirects to `/work-items/{id}#notes` on success; re-renders the detail page with an inline notification banner on validation failure. |
| `routes/work-items/detail.njk`                                     | Renders existing notes (newest-first as the backend projects them) plus a `govukCharacterCount` form (`maxlength: 4000` mirrors `WorkItemService.MaxNoteLength`).                  |

### Conventions

- The detail template is intentionally permissive — every authenticated
  user sees the add-note form. Authorization is the backend's job.
- Note text is rendered with `white-space: pre-wrap` so line breaks the
  assessor entered are preserved without enabling HTML.
- Author display falls back through `createdByName → createdBy → "Unknown"`
  so a note remains attributable even if the user-name header was missing
  at write time.

## Audit log (RA-97)

A framework-provided **audit log** records every state-changing action
that has occurred against a work item: task completions, action
applications, assignment changes, notes added. The log lives on its own
page at `/work-items/{id}/audit-log` so the detail view stays focused on
the work item's current state, tasks and actions; the detail page links
out to it. Modules inherit the timeline for free — they do not register
anything to opt in.

### Wiring

| Layer                                                                    | What it does                                                                                                                                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend-api.js` `getWorkItem`                                           | The backend already includes `auditLog` (oldest-first) on the `WorkItemResponse`; nothing new to call.                                                                          |
| `core/audit-log.js` `decorateAuditLog(entries)`                          | Adds a one-line `summary` per entry derived from its `details` (e.g. task display name, `from → to` state, assignee name change). Pure helper.                                  |
| `routes/work-items/audit-log.controller.js` `workItemAuditLogController` | Re-fetches the work item, decorates the entries with `decorateAuditLog`, and renders the standalone audit log template.                                                         |
| `routes/work-items/audit-log.njk`                                        | Renders entries as an ordered list under the **Audit log** heading, in the order the backend projected them (chronological, oldest-first), with a link back to the detail page. |
| `routes/work-items/detail.njk`                                           | Renders a **View audit log** link to `/work-items/{id}/audit-log` instead of the timeline itself.                                                                               |

### Conventions

- The backend is the source of truth for ordering — the frontend never
  re-sorts. If a project ever wants newest-first, change the backend
  projection (and the docs above).
- Author display falls back through `createdByName → createdBy → "System"`.
- The summary is **derived**, not authored: if a new action or a new
  detail key is added on the backend, extend `summariseAuditEntry` so the
  template stays declarative.

## Example: re-accreditation module (RA-98)

Reference frontend module mirroring the backend's `ReAccreditationType`. All
files live under `src/server/work-items/re-accreditation/`:

| File                                          | Role                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `module.js`                                   | Exports `reAccreditationModule = { type, register }`. The `type` block takes its states and transitions from the shared Standard workflow (`core/standard-workflow.js`, RA-739): states (`submitted`, `duly-made`, `assessment-started`, `assessment-in-progress`, `awaiting-decision`, `queried`, `updated`, `approved-pending-contact`, `rejected-pending-contact`, terminal `approved` / `rejected` / `withdrawn`), per-state placeholder tasks and the transitions (`duly-make`, `duly-make-during-query`, `start-assessment`, `sla-extend`, `submit-for-decision`, `close-query-for-determination` (RA-884, management-be v20), `make-determination-*`, `confirm-contact-*`, `withdraw*`, `query-during-*`, `resume-during-*`, `continue-review-during-*`). It mirrors the backend's declaration except where the backend declares one action id from more than one state: `assertValidWorkItemModule` requires unique action ids, so management-be's four extra transitions from `assessment-started` are not redeclared. `submit-for-decision` and `sla-extend` (→ `assessment-in-progress`) are covered by keying Make determination (`decision/eligibility.js`) and the Change determination deadline link (`detail.controller.js`) off the state the `startsOnSelfAssign` transition lands on (`core/engine.js` `resolveSelfAssignLandingState`); `query-during-assessment` is covered the same way by `isQueryState` (`routes/work-items/re-accreditation-cta.js`). Make determination and `isQueryState` both read their entry states through `core/engine.js` `resolveActionEntryStates` (the declared from-states of the matching actions plus that landing state); the deadline link cannot, because it reads the backend projection rather than the declaration. `isQueryState` gates the Query link and the query page from the module's non-caller-invocable `query-during-*` declarations (RA-000: management-be v19 no longer projects them into `availableActions`). Nothing is needed for `withdraw-during-assessment`, as the Case Management service hides every `withdraw-*` action (RA-317). The `register` callback registers the v1 detail template with the framework and is otherwise a no-op — every state-changing UI action goes through the framework's generic routes. |
| `module.test.js`                              | Verifies the module passes `assertValidWorkItemModule`, that the type's shape matches expectations, and that `register` makes the v1 detail template resolvable from the framework registry.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `../../routes/re-accreditation/detail-v1.njk` | Type-specific detail template selected by the framework when a work item's `(typeId, templateVersion)` is `(re-accreditation, v1)`. Extends `work-items/detail.njk` so it inherits summary, tasks, actions, notes and the audit-log link, and layers a re-accreditation-specific tagline on top.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Wired into the application by a single line in `src/server/work-items/modules.js`:

```js
import { reAccreditationModule } from './re-accreditation/module.js'
export const workItemModules = [reAccreditationModule]
```

The states / tasks / transitions are placeholders for the PoC per the AC; the
intended workflow diagram is referenced in RA-85.
