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
  parseModerationHistory,
  parsePostImageRef,
  type CanonicalReportStatus,
} from '../../cloudflare-lib/community';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError } from '../../cloudflare-lib/types';

type ModerationAction =
  | 'under_review'
  | 'resolve_report'
  | 'dismiss_report'
  | 'delete_post'
  | 'delete_comment';

const VALID_ACTIONS = new Set<ModerationAction>([
  'under_review',
  'resolve_report',
  'dismiss_report',
  'delete_post',
  'delete_comment',
]);

/**
 * Owner-only community report moderation endpoint.
 * - Updates ONLY the 4 allowed keys on /communityReports/{reportId}:
 *   ['status', 'decisionNote', 'moderationHistory', 'updatedAt']
 * - Deletes Spark-plan /communityPosts/{postId}/images/{imageId} when deleting a post.
 * - Appends { status, action, note, moderatorId, atMillis } to moderationHistory (max 50).
 * - Optionally sends a MODERATION notification to the target author or reporter.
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

  const rawNote =
    optionalString(ctx.payload.decisionNote, 'decisionNote', 300) ??
    optionalString(ctx.payload.resolutionNote, 'resolutionNote', 300) ??
    '';
  const decisionNote = rawNote.trim().slice(0, 300);

  const notifyUser =
    ctx.payload.notifyUser === undefined
      ? true
      : requireStrictBoolean(ctx.payload.notifyUser, 'notifyUser');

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
  let imageDeleted = false;
  let alreadyMissing = false;
  let targetAuthorId =
    typeof reportData.targetAuthorId === 'string' && reportData.targetAuthorId.trim()
      ? reportData.targetAuthorId.trim()
      : typeof reportData.authorId === 'string' && reportData.authorId.trim()
        ? reportData.authorId.trim()
        : '';

  if (action === 'delete_post') {
    if (!resolvedPostId) {
      throw new ApiError('invalid-argument', 'This report does not reference a postId to delete.');
    }
    const postSnap = await ctx.db.get('communityPosts', resolvedPostId);
    if (!postSnap.exists || !postSnap.data) {
      alreadyMissing = true;
    } else {
      if (!targetAuthorId && typeof postSnap.data.authorId === 'string') {
        targetAuthorId = postSnap.data.authorId.trim();
      }
      const { imageId } = parsePostImageRef(resolvedPostId, postSnap.data);
      if (imageId) {
        try {
          await ctx.db.deleteCommunityPostImage(resolvedPostId, imageId);
          imageDeleted = true;
        } catch (err) {
          if (!(err instanceof ApiError && err.code === 'not-found')) {
            throw err;
          }
        }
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
    }
  } else if (action === 'delete_comment') {
    if (!resolvedPostId || !resolvedCommentId) {
      throw new ApiError(
        'invalid-argument',
        'Both postId and commentId are required to delete a comment.'
      );
    }
    if (!targetAuthorId) {
      try {
        const comments = await ctx.db.listSubcollection('communityPosts', resolvedPostId, 'comments', 100);
        const match = comments.find((c) => c.id === resolvedCommentId);
        if (match?.data && typeof match.data.authorId === 'string') {
          targetAuthorId = match.data.authorId.trim();
        }
      } catch {
        // Proceed with comment delete.
      }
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

  const newStatus: CanonicalReportStatus =
    action === 'under_review'
      ? 'UNDER_REVIEW'
      : action === 'dismiss_report'
        ? 'DISMISSED'
        : 'RESOLVED';

  const nowMs = Date.now();
  const existingHistory = parseModerationHistory(reportData.moderationHistory);
  const historyEntry = {
    status: newStatus,
    action,
    note: decisionNote,
    moderatorId: actor.uid,
    atMillis: nowMs,
  };
  const moderationHistory = [...existingHistory, historyEntry].slice(-50);

  // Strictly update ONLY status, decisionNote, moderationHistory, updatedAt.
  await ctx.db.update('communityReports', reportId, {
    status: newStatus,
    decisionNote,
    moderationHistory,
    updatedAt: SERVER_TIMESTAMP,
  });

  // Optionally create a MODERATION notification for author (content removed) or reporter (report update).
  let notificationSent = false;
  if (notifyUser) {
    const reporterId =
      typeof reportData.reporterId === 'string' && reportData.reporterId.trim()
        ? reportData.reporterId.trim()
        : '';
    const recipientId =
      action === 'delete_post' || action === 'delete_comment'
        ? targetAuthorId || reporterId
        : reporterId || targetAuthorId;

    if (recipientId && recipientId !== actor.uid) {
      const baseMsg =
        action === 'delete_post'
          ? 'Your reported community post was removed for violating guidelines.'
          : action === 'delete_comment'
            ? 'Your reported comment was removed for violating guidelines.'
            : action === 'under_review'
              ? 'Your community report is now under moderator review.'
              : action === 'dismiss_report'
                ? 'A moderator reviewed your report and took no removal action.'
                : 'A moderator has resolved your community report.';
      const message = decisionNote ? `${baseMsg} Note: ${decisionNote}`.slice(0, 200) : baseMsg;
      try {
        const notif = await createModerationNotification(ctx.db, {
          recipientId,
          actorId: actor.uid,
          postId: action === 'delete_post' ? null : resolvedPostId ?? null,
          message,
        });
        notificationSent = notif.sent;
      } catch {
        notificationSent = false;
      }
    }
  }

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
      imageDeleted,
      notificationSent,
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
    decisionNote,
    moderationHistory,
    contentDeleted,
    imageDeleted,
    alreadyMissing,
    notificationSent,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
