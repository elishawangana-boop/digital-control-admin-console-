import {
  createAdminHandler,
  requireActiveAdmin,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { randomUuid } from '../../cloudflare-lib/crypto';
import { sendDeviceTokenAnnouncement } from '../../cloudflare-lib/fcm';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import {
  extractTargetUserId,
  normalizeSupportStatus,
  toAndroidReportStatus,
  type SupportCollectionName,
} from '../../cloudflare-lib/supportCollections';
import { extractAllUserFcmTokens } from '../../cloudflare-lib/userTokens';
import { ApiError, PROJECT_ID, VALID_STATUSES } from '../../cloudflare-lib/types';

/**
 * Appends an authorized admin reply to a support case in /supportCases or Android
 * /supportReports, syncs adminNote + status, optionally sends an FCM push notification
 * if a device token exists, and logs an immutable audit event.
 * For /supportReports, writes Android's exact reply shape with integer epoch ms
 * createdAt and preserves every existing array entry verbatim.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'support.manage');

  const caseId = requireValidId(ctx.payload.caseId, 'caseId');
  const message = requireString(ctx.payload.message, 'message', 1, 2000);
  const requestedStatus =
    ctx.payload.nextStatus === undefined || ctx.payload.nextStatus === ''
      ? undefined
      : requireString(ctx.payload.nextStatus, 'nextStatus', 1, 32);

  if (requestedStatus && !VALID_STATUSES.has(requestedStatus)) {
    throw new ApiError('invalid-argument', 'Invalid status value.');
  }

  const nowMs = Date.now();
  const replyId = `rpl_${randomUuid().replace(/-/g, '').slice(0, 16)}`;
  const senderDisplay = actor.displayName || 'Digital Control Support';

  const result = await ctx.db.runTransaction(async (tx) => {
    let collectionName: SupportCollectionName = 'supportCases';
    let snap = await tx.get('supportCases', caseId);
    if (!snap.exists || !snap.data) {
      snap = await tx.get('supportReports', caseId);
      if (!snap.exists || !snap.data) {
        throw new ApiError('not-found', 'Support case not found.');
      }
      collectionName = 'supportReports';
    }

    const existing = snap.data;
    const previousStatus = normalizeSupportStatus(existing.status);
    if (previousStatus === 'closed' && actor.role !== 'owner') {
      throw new ApiError(
        'failed-precondition',
        'Closed support cases can only be reopened or replied to by the Owner Administrator.'
      );
    }

    const existingReplies = Array.isArray(existing.replies)
      ? existing.replies.filter(
          (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        )
      : [];
    if (existingReplies.length >= 100) {
      throw new ApiError(
        'failed-precondition',
        'This support case has reached the maximum reply limit (100).'
      );
    }

    const nextStatus =
      requestedStatus ??
      (previousStatus === 'open' || previousStatus === 'in_progress'
        ? 'waiting_user'
        : previousStatus);

    const storedReply =
      collectionName === 'supportReports'
        ? {
            sender: senderDisplay,
            senderRole: 'ADMIN',
            senderId: actor.uid,
            message,
            kind: 'TEXT',
            createdAt: nowMs,
          }
        : {
            id: replyId,
            senderRole: 'admin',
            senderName: senderDisplay,
            senderUid: actor.uid,
            body: message,
            createdAt: new Date(nowMs).toISOString(),
          };

    const updatePayload: Record<string, unknown> =
      collectionName === 'supportReports'
        ? {
            replies: [...existingReplies, storedReply],
            status: toAndroidReportStatus(nextStatus),
            adminNote: message,
            updatedAt: SERVER_TIMESTAMP,
          }
        : {
            replies: [...existingReplies, storedReply],
            lastReplyText: message.slice(0, 240),
            lastReplyAt: SERVER_TIMESTAMP,
            status: nextStatus,
            assignedToUid: actor.uid,
            assignedToName: actor.displayName,
            updatedAt: SERVER_TIMESTAMP,
            readAt: SERVER_TIMESTAMP,
            readByUid: actor.uid,
            readByName: actor.displayName || actor.email || 'Administrator',
          };

    if (collectionName === 'supportReports') {
      updatePayload.adminNote = message;
    }

    tx.update(collectionName, caseId, updatePayload);

    const userId = extractTargetUserId(existing);

    const subject =
      typeof existing.subject === 'string' && existing.subject.trim()
        ? existing.subject.trim()
        : typeof existing.title === 'string' && existing.title.trim()
          ? existing.title.trim()
          : 'Support request';

    return { collectionName, userId, subject, nextStatus };
  });

  // Attempt optional push notification to the user's Android device.
  let pushStatus: 'sent' | 'partial' | 'failed' | 'queued' = 'queued';
  let pushNote = 'Reply saved to the ticket. The user will see it inside the app.';
  if (result.userId) {
    try {
      const userSnap = await ctx.db.get('users', result.userId);
      const tokens = await extractAllUserFcmTokens(ctx.db, result.userId, userSnap.data);
      if (tokens.length > 0) {
        const dispatch = await sendDeviceTokenAnnouncement({
          projectId: PROJECT_ID,
          accessToken: ctx.accessToken,
          tokens,
          title: `Support reply: ${result.subject.slice(0, 60)}`,
          body: message.slice(0, 180),
          notificationId: replyId,
        });
        pushStatus = dispatch.status;
        pushNote =
          dispatch.status === 'sent'
            ? 'Reply saved and push notification delivered to the user.'
            : dispatch.deliveryNote;
      } else {
        pushNote = 'Reply saved. The user has no push token registered yet, so they will see it when checking Support in the app.';
      }
    } catch {
      pushNote = 'Reply saved. Push notification could not be sent right now.';
    }
  }

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.case_replied',
    targetResource: `${result.collectionName}/${caseId}`,
    result: 'success',
    metadata: { replyId, nextStatus: result.nextStatus, pushStatus },
  });

  return {
    caseId,
    reply: {
      id: replyId,
      senderRole: 'admin' as const,
      senderName: senderDisplay,
      senderId: actor.uid,
      body: message,
      kind: 'TEXT' as const,
      createdAt: new Date(nowMs).toISOString(),
    },
    status: result.nextStatus,
    pushStatus,
    pushNote,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
