/**
 * RA-936. A work item's submission reference, or null when it has none (a
 * work item stored before RA-739).
 */
export function submissionReferenceOf(workItem) {
  return workItem?.payload?.submissionReference ?? null
}

/**
 * RA-936 (B1). The action pages (Duly make, Make determination, Confirm
 * applicant contact, Change valid from / valid to date) caption the
 * submission reference on the line under "Application reference <ref>", in
 * the same style: `Submission reference SUB-…`. A work item stored before
 * RA-739 has no submission reference, so it gets no line (null).
 */
export function submissionReferenceCaption(workItem) {
  const submissionRef = submissionReferenceOf(workItem)
  return submissionRef ? `Submission reference ${submissionRef}` : null
}
