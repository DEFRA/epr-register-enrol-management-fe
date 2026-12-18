/**
 * Audit log detail rows for delivery to systems outside the Case Management
 * service: GOV.UK Notify notifications and Registration & Accreditation
 * service status pushes. Split out of `audit-log.js` to keep that module
 * within size limits; `detailRowsForAuditEntry` dispatches here.
 */

/** Who an email went to, as the backend records it (RA-658). */
const RECIPIENT_ROLE_LABELS = { operator: 'Operator', regulator: 'Regulator' }

/**
 * The detail rows of a notification entry, in display order: the label, the
 * `details` field it comes from, and how the row is shown.
 */
const NOTIFICATION_ROWS = [
  ['Notification type', 'templateKey'],
  ['Recipient', 'recipient'],
  ['Recipient type', 'recipientRole', { label: RECIPIENT_ROLE_LABELS }],
  ['Event', 'lifecycleEvent'],
  ['Reference', 'reference'],
  ['Nation', 'nation'],
  ['Template ID', 'templateId'],
  ['Status', 'status'],
  ['Provider message ID', 'providerMessageId'],
  ['Email subject', 'emailSubject'],
  ['Email content', 'emailBody', { multiline: true }],
  ['Reason', 'reason'],
  ['Error', 'errorMessage', { multiline: true }]
]

/**
 * Project the structured details of a notification audit entry (RA-234).
 *
 * The backend's `WorkItemNotificationSender` stamps
 * these fields onto the entry's `details` dictionary:
 *   - `templateKey`        — the GOV.UK Notify template that was (or would
 *                            have been) used; surfaced as "Notification type".
 *   - `recipient`          — the address the email went to: the operator's,
 *                            or the regulator mailbox (sent / failed only;
 *                            absent on a skip, which never resolved one).
 *   - `reference`          — the application reference the email quotes (a
 *                            submission email quotes the submission reference).
 *   - `nation`             — the UK nation the work item routed to, which is
 *                            what selects the regulator mailbox (regulator
 *                            sends only; absent on operator-facing ones, and
 *                            null when the item was never routed).
 *   - `providerMessageId`  — the Notify message id (sent / failed; may be
 *                            null on a failure that never reached Notify).
 *   - `recipientRole`      — "operator" or "regulator".
 *   - `lifecycleEvent`     — what triggered the email (RA-658): "submitted",
 *                            or the action id or assignment change.
 *   - `templateId`         — the Notify template the email was built from.
 *   - `status`             — accepted / failed / skipped (RA-658).
 *   - `emailSubject` / `emailBody` — the email as Notify rendered it (sent
 *                            only, RA-658).
 *   - `reason`             — why a send was skipped (skipped only, e.g.
 *                            "missing-operator-email").
 *   - `errorMessage`       — the Notify error text (failed only).
 *
 * Only fields actually present on the entry are rendered, mirroring the
 * other audit actions; we never invent rows for absent fields.
 */
export function notificationDetailRows(entry, details) {
  const rows = []
  for (const [key, field, { label, multiline } = {}] of NOTIFICATION_ROWS) {
    const raw = details[field]
    if (raw) {
      const row = { key, value: label?.[raw] ?? raw }
      if (multiline) {
        row.multiline = true
      }
      rows.push(row)
    }
  }
  const actor = entry.createdByName ?? entry.createdBy
  if (actor) {
    rows.push({ key: 'Triggered by', value: actor })
  }
  return rows
}

/**
 * Project the structured details of a Registration & Accreditation service
 * status-push audit entry (RA-368).
 *
 * The backend's `WorkItemStatusPushHook` stamps these fields onto the
 * entry's `details` dictionary for every generic action/transition it
 * pushes on to the Registration & Accreditation service:
 *   - `actionId` / `actionDisplayName` — the Case Management service action
 *     that fired the push.
 *   - `fromStateId` / `toStateId`      — the Case Management service state
 *     transition.
 *   - `toStateDisplayName`             — the state the Registration &
 *     Accreditation service was told about.
 *   - `reason`                         — why a push was skipped (skipped
 *                                        only, e.g. push disabled).
 *   - `errorMessage`                   — the error text (failed only).
 *
 * Only fields actually present on the entry are rendered, mirroring the
 * notification detail rows above; we never invent rows for absent fields.
 */
export function statusPushDetailRows(entry, details) {
  const rows = []
  const action = details.actionDisplayName ?? details.actionId
  if (action) {
    rows.push({ key: 'Action', value: action })
  }
  if (details.fromStateId) {
    rows.push({ key: 'Previous state', value: details.fromStateId })
  }
  const toState = details.toStateDisplayName ?? details.toStateId
  if (toState) {
    rows.push({ key: 'New state', value: toState })
  }
  if (details.reason) {
    rows.push({ key: 'Reason', value: details.reason })
  }
  if (details.errorMessage) {
    rows.push({ key: 'Error', value: details.errorMessage, multiline: true })
  }
  const actor = entry.createdByName ?? entry.createdBy
  if (actor) {
    rows.push({ key: 'Triggered by', value: actor })
  }
  return rows
}
