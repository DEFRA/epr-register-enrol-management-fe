/**
 * The request type label for an ORS case whose site may be an approved or a
 * registered ORS (RA-659 new, RA-782 update): "<verb> approved ORS" when the
 * site is explicitly `selected` (RA-667), else "<verb> registered ORS". With
 * no flag (an item submitted before the operator backend sent it) it reads
 * as registered, the safer of the two when it isn't known. In core, as both
 * modules use it and no module depends on another.
 *
 * @param {string} verb the label's first word, e.g. 'New' or 'Update'
 * @param {object} payload work item payload
 * @param {object} [options]
 * @param {boolean} [options.approvedWhenUnknown] reads a site as approved
 *   unless its `selected` is false
 * @returns {string}
 */
export function describeOrsRequestType(
  verb,
  payload,
  { approvedWhenUnknown = false } = {}
) {
  const selected = payload?.site?.selected
  const approved = approvedWhenUnknown ? selected !== false : selected === true
  const kind = approved ? 'approved' : 'registered'
  return `${verb} ${kind} ORS`
}
