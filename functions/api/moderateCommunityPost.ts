import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import {
  createModerationNotification,
  parsePostImageRef,
} from '../../cloudflare-lib/community';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError } from '../../cloudflare-lib/types';

type PostModerationAction = 'hide' | 'restore' | 'delete';

const VALID_POST_ACTIONS = new Set<PostModerationAction>(['hide', 'restore', 'delete']);

/**
 * Owner-only community post moderation endpoint:
 * - hide/restore strictly updates ONLY { status, updatedAt }.
 * - delete also deletes Spark-plan /communityPosts/{postId}/images/{imageId} if present.
 * - Optionally writes a MODERATION notification in /communityNotifications.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'analytics.view');
  requireOwner(actor);

  const postId = requireValidId(ctx.payload.postId, 'postId');
  const rawAction = requireString(ctx.payload.action, 'action', 1, 16);
  if (!VALID_POST_ACTIONS.has(rawAction as PostModerationAction)) {
    throw new ApiError('invalid-argument', 'action must be hide, restore, or delete.');
  }
  const action = rawAction as PostModerationAction;
  const note = optionalString(ctx.payload.note, 'note', 160) ?? '';
  const notifyAuthor =
    ctx.payload.notifyAuthor === undefined
      ? true
      : requireStrictBoolean(ctx.payload.notifyAuthor, 'notifyAuthor');

  const snap = await ctx.db.get('communityPosts', postId);
  if (!snap.exists || !snap.data) {
    throw new ApiError('not-found', `Community post "${postId}" was not found.`);
  }

  const postData = snap.data;
  const authorId = typeof postData.authorId === 'string' ? postData.authorId.trim() : '';
  const { imageId } = parsePostImageRef(postId, postData);

  let nextStatus: 'ACTIVE' | 'HIDDEN' | 'DELETED' = 'ACTIVE';
  let imageDeleted = false;

  if (action === 'hide' || action === 'restore') {
    nextStatus = action === 'hide' ? 'HIDDEN' : 'ACTIVE';
    // Strictly update ONLY status and updatedAt per Android community schema.
    await ctx.db.update('communityPosts', postId, {
      status: nextStatus,
      updatedAt: SERVER_TIMESTAMP,
    });
  } else {
    nextStatus = 'DELETED';
    if (imageId) {
      try {
        await ctx.db.deleteCommunityPostImage(postId, imageId);
        imageDeleted = true;
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'not-found')) {
          throw err;
        }
      }
    }
    await ctx.db.delete('communityPosts', postId);
  }

  let notificationSent = false;
  if (notifyAuthor && authorId && authorId !== actor.uid) {
    const defaultMsg =
      action === 'hide'
        ? 'Your community post was hidden by a moderator pending review.'
        : action === 'restore'
          ? 'Your community post has been restored and is visible again.'
          : 'Your community post was removed for violating community guidelines.';
    const message = note ? `${defaultMsg} Note: ${note}`.slice(0, 200) : defaultMsg;
    try {
      const notif = await createModerationNotification(ctx.db, {
        recipientId: authorId,
        actorId: actor.uid,
        postId: action === 'delete' ? null : postId,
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
    action: 'community.post_moderated',
    targetResource: `communityPosts/${postId}`,
    result: 'success',
    metadata: {
      moderationAction: action,
      nextStatus,
      imageDeleted,
      notificationSent,
    },
  });

  return {
    postId,
    action,
    status: nextStatus,
    imageDeleted,
    notificationSent,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
