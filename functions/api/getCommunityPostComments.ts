import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireValidId,
} from '../../cloudflare-lib/adminCore';
import { mapCommunityComment } from '../../cloudflare-lib/community';

/**
 * Owner-only read endpoint for threaded comments on /communityPosts/{postId}/comments.
 * Exposes parentCommentId, replyToNickname, and reportCount (zero email addresses).
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'analytics.view');
  requireOwner(actor);

  const postId = requireValidId(ctx.payload.postId, 'postId');
  const docs = await ctx.db.listSubcollection('communityPosts', postId, 'comments', 100);

  const comments = docs
    .map((docSnap) => mapCommunityComment(docSnap.id, postId, docSnap.data ?? {}))
    .sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return ta - tb;
    });

  return { postId, comments };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
