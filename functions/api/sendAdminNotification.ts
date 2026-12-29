import {
  createAdminHandler,
  ensureUserExists,
  requireActiveAdmin,
  requireOwner,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { sha256Hex } from '../../cloudflare-lib/crypto';
import { sendDeviceTokenAnnouncement, type FcmDispatchResult } from '../../cloudflare-lib/fcm';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { extractAllUserFcmTokens } from '../../cloudflare-lib/userTokens';
import { ApiError, PROJECT_ID, VALID_AUDIENCES } from '../../cloudflare-lib/types';

/**
 * 9. Owner-only notification dispatch endpoint with atomic duplicate suppression.
 * - Broadcasts (`all_users` / `active_users`) publish the exact 4-field document to
 *   `/communityAnnouncements/{notificationId}` so it appears in the Android app's pinned
 *   Official Announcements card AND triggers the untouched `onCommunityAnnouncementCreated`
 *   Cloud Function (which delivers FCM to topic `community_announcements` with no duplicate send).
 * - Direct messages (`specific_user`) stay private (never posted to `communityAnnouncements`)
 *   and push via FCM HTTP v1 to `/users/{uid}/fcmTokens`.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'notifications.manage');
  requireOwner(actor);

  const audience = requireString(ctx.payload.audience, 'audience', 1, 32);
  if (!VALID_AUDIENCES.has(audience)) {
    throw new ApiError('invalid-argument', 'Invalid audience.');
  }

  const isBroadcast = audience !== 'specific_user';
  const title = requireString(ctx.payload.title, 'title', 1, isBroadcast ? 80 : 120);
  const body = requireString(ctx.payload.body, 'body', 1, isBroadcast ? 400 : 1000);

  let targetUserId: string | undefined;
  if (audience === 'specific_user') {
    targetUserId = requireValidId(ctx.payload.targetUserId, 'targetUserId');
    await ensureUserExists(ctx, targetUserId);
  } else if (ctx.payload.targetUserId !== undefined && ctx.payload.targetUserId !== '') {
    throw new ApiError(
      'invalid-argument',
      'targetUserId must only be supplied when audience is "specific_user".'
    );
  }

  const hourBucket = new Date().toISOString().slice(0, 13);
  const dedupHash = (
    await sha256Hex(`${title}|${body}|${audience}|${targetUserId ?? ''}|${hourBucket}`)
  ).slice(0, 20);
  const notificationId = `ntf_${dedupHash}`;

  try {
    await ctx.db.create('notificationHistory', notificationId, {
      notificationId,
      title,
      body,
      source: 'admin_announcement',
      audience,
      ...(targetUserId ? { targetUserId } : {}),
      status: 'queued',
      createdBy: actor.uid,
      createdAt: SERVER_TIMESTAMP,
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'already-exists') {
      throw new ApiError(
        'already-exists',
        'An identical announcement was already sent or queued in this hour window. Duplicate suppressed.'
      );
    }
    throw error;
  }

  let dispatch: FcmDispatchResult;

  if (isBroadcast) {
    // Write strictly the 4 fields expected by Android app & communityAnnouncements rules.
    await ctx.db.create('communityAnnouncements', notificationId, {
      title,
      body,
      createdBy: actor.uid,
      createdAt: SERVER_TIMESTAMP,
    });

    dispatch = {
      status: 'sent',
      targetCount: 1,
      successCount: 1,
      failureCount: 0,
      deliveryNote:
        'Published to Official Announcements in the Android Community feed. The existing onCommunityAnnouncementCreated trigger pushes it to devices subscribed to "community_announcements".',
    };
  } else {
    const userSnap = await ctx.db.get('users', targetUserId!);
    const tokens = await extractAllUserFcmTokens(ctx.db, targetUserId!, userSnap.data);
    dispatch = await sendDeviceTokenAnnouncement({
      projectId: PROJECT_ID,
      accessToken: ctx.accessToken,
      tokens,
      title,
      body,
      notificationId,
    });
  }

  await ctx.db.update('notificationHistory', notificationId, {
    status: dispatch.status,
    targetCount: dispatch.targetCount,
    successCount: dispatch.successCount,
    failureCount: dispatch.failureCount,
    deliveryNote: dispatch.deliveryNote,
    ...(dispatch.status === 'sent' || dispatch.status === 'partial'
      ? { sentAt: SERVER_TIMESTAMP }
      : {}),
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: `notification.${dispatch.status}`,
    targetResource: isBroadcast
      ? `communityAnnouncements/${notificationId}`
      : `notificationHistory/${notificationId}`,
    result: dispatch.status === 'failed' ? 'failure' : 'success',
    metadata: {
      audience,
      ...(targetUserId ? { targetUserId } : {}),
      publishedToCommunity: isBroadcast,
      targetCount: dispatch.targetCount,
      successCount: dispatch.successCount,
      failureCount: dispatch.failureCount,
    },
  });

  return {
    notificationId,
    status: dispatch.status,
    targetCount: dispatch.targetCount,
    successCount: dispatch.successCount,
    failureCount: dispatch.failureCount,
    deliveryNote: dispatch.deliveryNote,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
