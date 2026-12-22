/**
 * RA-936 (B1). The action pages (Duly make, Make determination, Confirm
 * applicant contact, Change valid from / valid to date) caption the
 * submission reference on the line under "Application reference <ref>", in
 * the same style: `Submission reference SUB-…`. A work item stored before
 * RA-739 has no submission reference, so it gets no line (null).
 */
export function submissionReferenceCaption(workItem) {
  const submissionRef = workItem?.payload?.submissionReference
  return submissionRef ? `Submission reference ${submissionRef}` : null
}
