import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { createModerationNotification } from '../../cloudflare-lib/community';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Owner-only endpoint to delete an individual comment from
 * /communityPosts/{postId}/comments/{commentId} and optionally send a
 * MODERATION notification to the comment author.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'analytics.view');
  requireOwner(actor);

  const postId = requireValidId(ctx.payload.postId, 'postId');
  const commentId = requireValidId(ctx.payload.commentId, 'commentId');
  const note = optionalString(ctx.payload.note, 'note', 160) ?? '';
  const notifyAuthor =
    ctx.payload.notifyAuthor === undefined
      ? true
      : requireStrictBoolean(ctx.payload.notifyAuthor, 'notifyAuthor');

  let authorId = '';
  try {
    const existingComments = await ctx.db.listSubcollection('communityPosts', postId, 'comments', 100);
    const match = existingComments.find((c) => c.id === commentId);
    if (match?.data && typeof match.data.authorId === 'string') {
      authorId = match.data.authorId.trim();
    }
  } catch {
    // Continue deletion even if author lookup failed.
  }

  let deleted = false;
  try {
    await ctx.db.deleteSubdocument('communityPosts', postId, 'comments', commentId);
    deleted = true;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'not-found') {
      throw new ApiError('not-found', 'Comment was not found or was already removed.');
    }
    throw error;
  }

  let notificationSent = false;
  if (notifyAuthor && authorId && authorId !== actor.uid) {
    const baseMsg = 'Your comment was removed by a moderator for violating community guidelines.';
    const message = note ? `${baseMsg} Note: ${note}`.slice(0, 200) : baseMsg;
    try {
      const notif = await createModerationNotification(ctx.db, {
        recipientId: authorId,
        actorId: actor.uid,
        postId,
        message,
      });
      notificationSent = notif.sent;
    } catch {
      notificationSent = false;
    }
  }

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'community.comment_deleted',
    targetResource: `communityPosts/${postId}/comments/${commentId}`,
    result: 'success',
    metadata: { postId, commentId, deleted, notificationSent },
  });

  return { postId, commentId, deleted, notificationSent };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
