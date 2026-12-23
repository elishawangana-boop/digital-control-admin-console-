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
import {
  sendDeviceTokenAnnouncement,
  sendTopicAnnouncement,
} from '../../cloudflare-lib/fcm';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, PROJECT_ID, VALID_AUDIENCES } from '../../cloudflare-lib/types';

function extractUserTokens(data: Record<string, unknown> | null): string[] {
  if (!data) return [];
  const collected: string[] = [];
  if (typeof data.fcmToken === 'string' && data.fcmToken.trim()) {
    collected.push(data.fcmToken.trim());
  }
  if (Array.isArray(data.fcmTokens)) {
    for (const item of data.fcmTokens) {
      if (typeof item === 'string' && item.trim()) {
        collected.push(item.trim());
      }
    }
  }
  return collected;
}

/**
 * 9. Owner-only notification dispatch endpoint with atomic duplicate suppression
 * and real FCM HTTP v1 delivery. Never replaces the four preserved Android
 * community notification triggers.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'notifications.manage');
  requireOwner(actor);

  const title = requireString(ctx.payload.title, 'title', 1, 120);
  const body = requireString(ctx.payload.body, 'body', 1, 1000);
  const audience = requireString(ctx.payload.audience, 'audience', 1, 32);

  if (!VALID_AUDIENCES.has(audience)) {
    throw new ApiError('invalid-argument', 'Invalid audience.');
  }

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

  const dispatch =
    audience === 'specific_user' && targetUserId
      ? await (async () => {
          const userSnap = await ctx.db.get('users', targetUserId);
          const tokens = extractUserTokens(userSnap.data);
          return sendDeviceTokenAnnouncement({
            projectId: PROJECT_ID,
            accessToken: ctx.accessToken,
            tokens,
            title,
            body,
            notificationId,
          });
        })()
      : await sendTopicAnnouncement({
          projectId: PROJECT_ID,
          accessToken: ctx.accessToken,
          title,
          body,
          notificationId,
        });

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
    targetResource: `notificationHistory/${notificationId}`,
    result: dispatch.status === 'failed' ? 'failure' : 'success',
    metadata: {
      audience,
      ...(targetUserId ? { targetUserId } : {}),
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
