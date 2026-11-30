import { GetObjectCommand } from '@aws-sdk/client-s3'

import { config } from '#/config/config.js'
import { getWorkItem } from '#/server/common/helpers/backend-api/backend-api.js'
import { s3Client } from '#/server/common/helpers/s3-client.js'
import { operatorResponseBesFiles } from '#/server/routes/add-overseas-site/operator-response.js'
import { createLogger } from '#/server/common/helpers/logging/logger.js'
import { filesIn } from '#/server/routes/work-items/application-summary.js'

const logger = createLogger()

/**
 * Streams a sampling-plan or BES-evidence file straight from S3 (RA-254-ish
 * follow-up: download on the case-management side). Mirrors DEFRA's
 * cdp-example-node-frontend file-controller pattern — direct S3 access, not
 * cdp-uploader (upload/scan only).
 *
 * Access control: this hits the same `getWorkItem` backend endpoint the
 * application-details page already uses, which 404s for a non-existent
 * work item id. There is no per-caseworker ownership check here — per
 * ADR-0005, `WorkItemTenancy`/`CanRead` was deliberately deleted from the
 * backend, and by design (RA-323) every caseworker holds the same role and
 * can see every case. No separate ownership check is written here on
 * purpose — this matches the system's documented "any caseworker sees any
 * case" model, not an oversight.
 */

/**
 * Every file a work item's payload can link to: re-accreditation's sampling
 * plan and each overseas site's BES evidence, (RA-739) the add-ORS
 * site's BES evidence under `payload.site`, and (RA-782) the BES evidence an
 * ORS update adds beside it (`payload.site.addedBesEvidence`).
 *
 * RA-483 deliberately does NOT filter deselected sites out here. This is a
 * lookup by `fileId`, reachable only from a link the summary renders — and
 * the summary no longer renders a removed site's BES evidence, so no link
 * to one is offered. Excluding them here would only break any already-
 * issued link to a file that was legitimately part of the submission, and
 * buys no access control: per ADR-0005 every caseworker may read every
 * case's files regardless.
 */
function filesOf(payload, workItem = null) {
  const overseasSites = payload?.overseasSites?.sites
  return [
    ...filesIn(payload?.samplingPlan),
    ...(Array.isArray(overseasSites) ? overseasSites : []).flatMap((site) =>
      filesIn(site?.besEvidence)
    ),
    ...filesIn(payload?.site?.besEvidence),
    ...filesIn(payload?.site?.addedBesEvidence),
    // RA-698: BES files the operator added in a query response.
    ...operatorResponseBesFiles(workItem)
  ]
}

function findFile(payload, fileId, workItem = null) {
  return filesOf(payload, workItem).find((file) => file?.fileId === fileId)
}

/**
 * Serves one file record: 404 without an S3 key, 422 unless its scan status is
 * Clean, otherwise streamed from S3 (404 if S3 fails). Shared by the
 * payload-based download above and the Accreditation summary tab's download
 * (RA-769), which differ only in where they find the record.
 *
 * @param {object} args
 * @param {object} args.h the response toolkit
 * @param {object|undefined} args.file `{ fileId, filename, contentType, scanStatus, s3Key, s3Bucket }`
 * @param {string} args.workItemId for the log
 */
export async function serveFile({ h, file, workItemId }) {
  if (!file || !file.s3Key) {
    return h.response('File not found').code(404)
  }

  if (file.scanStatus !== 'Clean') {
    return h
      .response('File is not available for download: scan status is not clean.')
      .code(422)
  }

  const bucket = file.s3Bucket || config.get('fileStorage.fallbackBucket')

  try {
    const response = await s3Client.send(
      new GetObjectCommand({ Bucket: bucket, Key: file.s3Key })
    )

    return h
      .response(response.Body)
      .header(
        'Content-Type',
        response.ContentType || file.contentType || 'application/octet-stream'
      )
      .header(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(file.filename || file.fileId)}"`
      )
      .code(200)
  } catch (err) {
    logger.error({ err, workItemId, fileId: file.fileId }, 'S3 download failed')
    return h.response('File not found').code(404)
  }
}

export const workItemDownloadFileController = {
  async handler(request, h) {
    const { id, fileId } = request.params
    const user = request.auth?.credentials

    const result = await getWorkItem({ workItemId: id, user })
    if (!result.ok) {
      return h.response('Not found').code(404)
    }

    const file = findFile(result.workItem?.payload, fileId, result.workItem)

    return serveFile({ h, file, workItemId: id })
  }
}
