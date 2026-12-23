import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { ApiError } from '../../cloudflare-lib/types';

/** 5. Permanently revoke a Support Administrator. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const targetUid = requireValidId(ctx.payload.targetUid, 'targetUid');

  if (targetUid === actor.uid) {
    throw new ApiError('failed-precondition', 'Owner cannot revoke their own account.');
  }

  const snapshotMeta = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get('admins', targetUid);
    if (!snap.exists || !snap.data) {
      throw new ApiError('not-found', 'Administrator record not found.');
    }
    const data = snap.data;
    if (data.role === 'owner') {
      throw new ApiError('failed-precondition', 'Cannot revoke singleton Owner.');
    }
    if (data.role !== 'support') {
      throw new ApiError('failed-precondition', 'Administrator record has an unsupported role.');
    }

    tx.delete('admins', targetUid);
    return {
      revokedEmail: typeof data.email === 'string' ? data.email : null,
      revokedRole: data.role,
      revokedDisplayName: typeof data.displayName === 'string' ? data.displayName : null,
    };
  });

  await ctx.auth.revokeRefreshTokens(targetUid);

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.revoked',
    targetResource: `admins/${targetUid}`,
    result: 'success',
    metadata: snapshotMeta,
  });

  return { uid: targetUid, revoked: true };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
