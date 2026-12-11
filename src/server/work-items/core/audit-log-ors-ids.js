/**
 * Audit log rendering for ORS ID corrections (RA-867).
 *
 * management-be appends an `ors-ids-corrected` entry (no state change) when
 * Reg-Accred corrects the ORS IDs a work item holds, on behalf of a Re/Ex
 * admin user. Details carry the `reason`, the `source`, a `siteCount` and,
 * for each corrected site N, `sites.N.siteId`, `sites.N.siteName`,
 * `sites.N.country`, `sites.N.from` and `sites.N.to`. A put-back of an earlier
 * correction also carries `reversalOf`, and either carries its `requestId`.
 */

export const ORS_IDS_CORRECTED_ACTION = 'ors-ids-corrected'

// management-be corrects at most 200 sites on one work item, so a larger count is corrupt.
const MAX_SITES = 200

/** The corrected sites, in the order management-be listed them. */
function correctedSites(details) {
  const count = Number.parseInt(details?.siteCount ?? '0', 10)
  if (!Number.isInteger(count) || count <= 0) {
    return []
  }
  return Array.from({ length: Math.min(count, MAX_SITES) }, (_, index) => ({
    siteId: details[`sites.${index}.siteId`],
    siteName: details[`sites.${index}.siteName`],
    country: details[`sites.${index}.country`],
    from: details[`sites.${index}.from`],
    to: details[`sites.${index}.to`]
  })).filter((site) => site.from && site.to)
}

/**
 * At-a-glance summary: the one change, or how many (empty without any). A put-back (`reversalOf` is the request
 * it undoes) says so, so it does not read as a second correction.
 */
export function summariseOrsIdsCorrected(details) {
  const sites = correctedSites(details)
  if (sites.length === 0) {
    return ''
  }
  const putBack = Boolean(details?.reversalOf)
  if (sites.length === 1) {
    return putBack
      ? `ORS ID correction put back, from ${sites[0].from} to ${sites[0].to}`
      : `ORS ID corrected from ${sites[0].from} to ${sites[0].to}`
  }
  return putBack
    ? `${sites.length} ORS ID corrections put back`
    : `${sites.length} ORS IDs corrected`
}

/**
 * Names a corrected site for its row. Case Management can write `siteId` as "" and `siteName` or `country`
 * as null, so fall back from the name to the site id, then to the country, then to the ORS ID itself.
 */
function siteLabel(site) {
  const name = site.siteName || (site.siteId ? `Site ${site.siteId}` : '')
  if (!name) {
    return site.country || `ORS ${site.from}`
  }
  return site.country && site.siteName ? `${name} (${site.country})` : name
}

/** Detail rows: one per corrected site, then the reason and source when present. */
export function orsIdsCorrectedRows(details) {
  return [
    ...correctedSites(details).map((site) => ({
      key: siteLabel(site),
      value: `Previous ${site.from}, corrected ${site.to}`
    })),
    { key: 'Reason', value: details?.reason, multiline: true },
    { key: 'Source', value: details?.source }
  ].filter((row) => row.value)
}
