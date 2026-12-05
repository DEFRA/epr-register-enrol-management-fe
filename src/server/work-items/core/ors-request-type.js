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
 * @returns {string}
 */
export function describeOrsRequestType(verb, payload) {
  const kind = payload?.site?.selected === true ? 'approved' : 'registered'
  return `${verb} ${kind} ORS`
}
