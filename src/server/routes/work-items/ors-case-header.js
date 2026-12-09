import { NO_PAYMENT } from '#/server/common/helpers/format/charge-amount.js'
import {
  assignedToEntry,
  chargeEntry,
  dueOnEntry,
  materialEntry,
  paymentDateEntry,
  requestTypeEntry,
  statusEntry
} from './case-header.js'
import { NO_VALUE } from './application-summary.js'

/**
 * The case header an ORS case shares: add-ORS's (RA-739 / RA-495) and the ORS
 * update's (RA-782). A site title ("Site name (ORS id)", as on the in-year
 * change list card), no organisation name or Org ID, and two rows of four
 * meta items. Shared here rather than in either type's folder, as no type
 * depends on another's.
 *
 * Add-ORS's has no reference caption: the breadcrumb already shows the
 * reference (user, 2026-11-19). The ORS update's has one (RA-782 AC1), and,
 * as it is never paid for, the "no payment" marker for its charge and payment
 * date (AC4). RA-813: the ORS withdrawal's is the update's layout, never
 * charged either, so its charge and payment date read "-" too, though the
 * caseworker records a payment date when duly making it (user, 2026-12-09). No header shows the location: every ORS Application summary
 * does (user, 2026-12-09).
 *
 * @param {object} args the `buildCaseHeader` arguments
 * @param {object} args.header the header fields every type shares
 * @param {object} args.workItem decorated work item
 * @param {object|null} args.assignment assignment view model, when available
 * @param {object} [options]
 * @param {boolean} [options.withReference] show the application reference
 *   above the title
 * @param {boolean} [options.charged] false for a type that is never charged
 * @param {boolean} [options.registrationOnly] true for a type that never
 *   belongs to an accreditation. The payload's `accreditationReference` is
 *   the whole submission's, so a mixed submission sets it on this type's
 *   items too.
 * @returns {object} the `appCaseHeader` macro params
 */
export function buildOrsCaseHeader(
  { header, workItem, assignment },
  {
    withReference = false,
    charged = true,
    registrationOnly = isRegistrationOnlyChange(workItem?.payload)
  } = {}
) {
  const payload = workItem?.payload ?? {}
  const caption = withReference ? { caption: header.applicationRef } : {}
  return {
    ...header,
    ...caption,
    title: siteTitle(payload.site),
    meta: meta({
      workItem,
      assignment,
      payload,
      charged,
      registrationOnly
    })
  }
}

/**
 * A registration-only change: a registered ORS added to a registration that
 * has no accreditation, so the operator backend sends a registration
 * reference and no `accreditationReference`.
 */
export function isRegistrationOnlyChange(payload) {
  return Boolean(
    payload?.registrationReference && !payload.accreditationReference
  )
}

/**
 * The accreditation number, or, for a registration-only change, the
 * registration number. Either shows a hyphen when empty.
 */
function referenceEntry(payload, registrationOnly) {
  if (registrationOnly) {
    return {
      key: 'registration-number',
      label: 'Registration number',
      value: payload.registrationReference || NO_VALUE
    }
  }
  return {
    key: 'accreditation-number',
    label: 'Accreditation number',
    value: payload.accreditationReference || NO_VALUE
  }
}

/** "Site name (ORS id)", as on the in-year change list card. */
function siteTitle(site) {
  const name = site?.siteName || NO_VALUE
  return site?.orsId ? `${name} (${site.orsId})` : name
}

/**
 * The same fields in the same places as re-accreditation's (user,
 * 2026-11-19), with the accreditation number where it has the registration
 * number (and the registration number when there is no accreditation: see
 * `referenceEntry`). No Site ID (the title has the ORS id).
 *
 * The charge is the site's own (`site.chargePence`), always with pence
 * ("£328.00"), even once a GOV.UK Pay card payment is recorded: the Payment
 * date row says it has been paid (team decision, RA-720). No Submitted by or
 * Submitted on, as in re-accreditation's. No Valid from date: the Application
 * summary shows it once the determination records one.
 */
function meta({ workItem, assignment, payload, charged, registrationOnly }) {
  return [
    requestTypeEntry(workItem),
    statusEntry(workItem),
    assignedToEntry(workItem, assignment),
    dueOnEntry(workItem),
    referenceEntry(payload, registrationOnly),
    materialEntry(payload),
    noPaymentUnless(charged, chargeEntry(payload.site?.chargePence)),
    noPaymentUnless(charged, paymentDateEntry(payload))
  ]
}

/** An uncharged type's charge and payment date read as the "no payment" marker. */
function noPaymentUnless(charged, entry) {
  return charged ? entry : { ...entry, value: NO_PAYMENT }
}
