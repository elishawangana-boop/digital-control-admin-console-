import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireOwner,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError } from '../../cloudflare-lib/types';

type ModerationAction =
  | 'resolve_report'
  | 'dismiss_report'
  | 'delete_post'
  | 'delete_comment';

const VALID_ACTIONS = new Set<ModerationAction>([
  'resolve_report',
  'dismiss_report',
  'delete_post',
  'delete_comment',
]);

/**
 * Owner-only community moderation endpoint.
 * Resolves/dismisses /communityReports items and optionally deletes reported
 * posts or comments safely while recording an immutable audit entry.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'analytics.view');
  requireOwner(actor);

  const reportId = requireValidId(ctx.payload.reportId, 'reportId');
  const rawAction = requireString(ctx.payload.action, 'action', 1, 32);
  if (!VALID_ACTIONS.has(rawAction as ModerationAction)) {
    throw new ApiError('invalid-argument', 'Invalid moderation action.');
  }
  const action = rawAction as ModerationAction;
  const resolutionNote = optionalString(ctx.payload.resolutionNote, 'resolutionNote', 500) ?? '';

  const reportSnap = await ctx.db.get('communityReports', reportId);
  if (!reportSnap.exists || !reportSnap.data) {
    throw new ApiError('not-found', `Report "${reportId}" was not found.`);
  }

  const reportData = reportSnap.data;
  const payloadPostId =
    ctx.payload.postId !== undefined && ctx.payload.postId !== ''
      ? requireValidId(ctx.payload.postId, 'postId')
      : undefined;
  const payloadCommentId =
    ctx.payload.commentId !== undefined && ctx.payload.commentId !== ''
      ? requireValidId(ctx.payload.commentId, 'commentId')
      : undefined;

  const storedPostId =
    typeof reportData.postId === 'string' && reportData.postId.trim()
      ? reportData.postId.trim()
      : undefined;
  const storedCommentId =
    typeof reportData.commentId === 'string' && reportData.commentId.trim()
      ? reportData.commentId.trim()
      : undefined;

  const resolvedPostId = payloadPostId ?? (storedPostId ? requireValidId(storedPostId, 'postId') : undefined);
  const resolvedCommentId =
    payloadCommentId ?? (storedCommentId ? requireValidId(storedCommentId, 'commentId') : undefined);

  let contentDeleted = false;
  let alreadyMissing = false;

  if (action === 'delete_post') {
    if (!resolvedPostId) {
      throw new ApiError('invalid-argument', 'This report does not reference a postId to delete.');
    }
    try {
      await ctx.db.delete('communityPosts', resolvedPostId);
      contentDeleted = true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not-found') {
        alreadyMissing = true;
      } else {
        throw error;
      }
    }
  } else if (action === 'delete_comment') {
    if (!resolvedPostId || !resolvedCommentId) {
      throw new ApiError(
        'invalid-argument',
        'Both postId and commentId are required to delete a comment.'
      );
    }
    try {
      await ctx.db.deleteSubdocument(
        'communityPosts',
        resolvedPostId,
        'comments',
        resolvedCommentId
      );
      contentDeleted = true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not-found') {
        alreadyMissing = true;
      } else {
        throw error;
      }
    }
  }

  const newStatus = action === 'dismiss_report' ? 'dismissed' : 'resolved';
  await ctx.db.update('communityReports', reportId, {
    status: newStatus,
    moderationAction: action,
    resolvedBy: actor.uid,
    resolvedAt: SERVER_TIMESTAMP,
    resolutionNote,
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'community.report_moderated',
    targetResource: `communityReports/${reportId}`,
    result: 'success',
    metadata: {
      moderationAction: action,
      newStatus,
      ...(resolvedPostId ? { postId: resolvedPostId } : {}),
      ...(resolvedCommentId ? { commentId: resolvedCommentId } : {}),
      ...(action === 'delete_post' || action === 'delete_comment'
        ? { contentDeleted, alreadyMissing }
        : {}),
    },
  });

  return {
    reportId,
    status: newStatus,
    action,
    contentDeleted,
    alreadyMissing,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
