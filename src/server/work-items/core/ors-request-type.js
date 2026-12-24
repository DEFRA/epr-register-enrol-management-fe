/**
 * Whether an ORS case's site is an approved ORS rather than a registered one
 * (RA-659 new, RA-782 update): true when the site is explicitly `selected`
 * (RA-667). With no flag (an item submitted before the operator backend sent
 * it) it reads as registered, the safer of the two when it isn't known,
 * unless the type says otherwise. In core, as both modules use it and no
 * module depends on another.
 *
 * @param {object} payload work item payload
 * @param {object} [options]
 * @param {boolean} [options.approvedWhenUnknown] reads a site as approved
 *   unless its `selected` is false
 * @returns {boolean}
 */
export function isApprovedOrs(payload, { approvedWhenUnknown = false } = {}) {
  const selected = payload?.site?.selected
  return approvedWhenUnknown ? selected !== false : selected === true
}

/**
 * The request type label for an ORS case whose site may be an approved or a
 * registered ORS: "<verb> approved ORS" when `isApprovedOrs`, else
 * "<verb> registered ORS".
 *
 * @param {string} verb the label's first word, e.g. 'New' or 'Update'
 * @param {object} payload work item payload
 * @param {object} [options] as `isApprovedOrs`
 * @param {boolean} [options.approvedWhenUnknown]
 * @returns {string}
 */
export function describeOrsRequestType(verb, payload, options) {
  const kind = isApprovedOrs(payload, options) ? 'approved' : 'registered'
  return `${verb} ${kind} ORS`
}
