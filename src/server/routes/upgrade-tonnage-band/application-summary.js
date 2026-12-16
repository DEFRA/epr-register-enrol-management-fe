import { tonnageBandLabel } from '#/server/routes/work-items/application-summary.js'

/**
 * RA-838 AC10. The tonnage band upgrade's Application summary (Figma 1:4973,
 * "Requested"): one Detail | Previous | Requested row, the accreditation's
 * tonnage band before and as requested, from management-be's
 * `payload.tonnageBand.fromBand` and `toBand` (PlannedTonnageBand names,
 * labelled as the re-accreditation summary labels them). A band the payload
 * lacks is the dash; one this service does not know shows as sent.
 *
 * @param {object} args
 * @param {object} args.workItem decorated work item
 * @returns {{ rows: object[] }}
 */
export function buildUpgradeTonnageBandSummary({ workItem }) {
  const band = workItem?.payload?.tonnageBand ?? {}
  return {
    rows: [
      {
        key: 'tonnage-band',
        label: 'Tonnage band',
        previous: tonnageBandLabel(band.fromBand),
        requested: tonnageBandLabel(band.toBand),
        changed: (band.fromBand ?? null) !== (band.toBand ?? null)
      }
    ]
  }
}
