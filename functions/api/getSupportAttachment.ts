import {
  createAdminHandler,
  requireActiveAdmin,
  requireValidId,
} from '../../cloudflare-lib/adminCore';
import { validateAttachmentDataUrl } from '../../cloudflare-lib/strictOverride';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Fetches a compressed screenshot payload from Spark-plan Firestore storage:
 *   /supportReports/{caseId}/attachments/{attachmentId}
 * Strictly validates IDs, RBAC (support.manage), image MIME type, and size limit.
 */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx, 'support.manage');

  const caseId = requireValidId(ctx.payload.caseId, 'caseId');
  const attachmentId = requireValidId(ctx.payload.attachmentId, 'attachmentId');

  const snap = await ctx.db.getSubdocument(
    'supportReports',
    caseId,
    'attachments',
    attachmentId
  );
  if (!snap.exists || !snap.data) {
    throw new ApiError('not-found', 'Screenshot attachment not found.');
  }

  const d = snap.data;
  const validated = validateAttachmentDataUrl(d.dataUrl, d.mimeType);
  const fileName =
    typeof d.fileName === 'string' && d.fileName.trim()
      ? d.fileName.trim().slice(0, 160)
      : `${attachmentId}.jpg`;
  const sizeBytes =
    typeof d.sizeBytes === 'number' && Number.isFinite(d.sizeBytes) && d.sizeBytes >= 0
      ? Math.trunc(d.sizeBytes)
      : 0;
  const createdAt =
    typeof d.createdAt === 'string'
      ? d.createdAt
      : typeof d.createdAt === 'number' && Number.isFinite(d.createdAt)
        ? new Date(d.createdAt).toISOString()
        : null;

  return {
    attachmentId,
    caseId,
    type: 'IMAGE',
    mimeType: validated.mimeType,
    fileName,
    sizeBytes,
    dataUrl: validated.dataUrl,
    createdAt,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
