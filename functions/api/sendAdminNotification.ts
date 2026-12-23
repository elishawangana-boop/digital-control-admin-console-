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
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, VALID_AUDIENCES } from '../../cloudflare-lib/types';

/**
 * 9. Owner-only notification dispatch queue with atomic duplicate suppression.
 * Queues documents as `status: 'queued'` — never replaces the four preserved
 * Android community notification triggers.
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
        'An identical announcement was already queued in this hour window. Duplicate suppressed.'
      );
    }
    throw error;
  }

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'notification.queued',
    targetResource: `notificationHistory/${notificationId}`,
    result: 'success',
    metadata: { audience, ...(targetUserId ? { targetUserId } : {}) },
  });

  return { notificationId, status: 'queued' };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
