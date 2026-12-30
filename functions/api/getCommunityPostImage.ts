import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireValidId,
} from '../../cloudflare-lib/adminCore';
import { validateAttachmentDataUrl } from '../../cloudflare-lib/strictOverride';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Owner-only lazy loader for Spark-plan post images stored at:
 *   /communityPosts/{postId}/images/{imageId}
 * Strictly validates IDs, image MIME type, and 500,000-char payload bound.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'analytics.view');
  requireOwner(actor);

  const postId = requireValidId(ctx.payload.postId, 'postId');
  const imageId = requireValidId(ctx.payload.imageId, 'imageId');

  const snap = await ctx.db.getCommunityPostImage(postId, imageId);
  if (!snap.exists || !snap.data) {
    throw new ApiError('not-found', 'Post image was not found.');
  }

  const d = snap.data;
  const validated = validateAttachmentDataUrl(d.dataUrl, d.mimeType);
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
    postId,
    imageId,
    mimeType: validated.mimeType,
    sizeBytes,
    dataUrl: validated.dataUrl,
    createdAt,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
