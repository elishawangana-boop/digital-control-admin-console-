import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError } from '../../cloudflare-lib/types';

/** 4. Deactivate or reactivate a Support Administrator. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const targetUid = requireValidId(ctx.payload.targetUid, 'targetUid');
  const active = requireStrictBoolean(ctx.payload.active, 'active');

  if (targetUid === actor.uid) {
    throw new ApiError('failed-precondition', 'Owner cannot deactivate their own account.');
  }

  const previousActive = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get('admins', targetUid);
    if (!snap.exists || !snap.data) {
      throw new ApiError('not-found', 'Administrator record not found.');
    }
    const data = snap.data;
    if (data.role === 'owner') {
      throw new ApiError('failed-precondition', 'Cannot deactivate singleton Owner.');
    }
    if (data.role !== 'support') {
      throw new ApiError('failed-precondition', 'Administrator record has an unsupported role.');
    }
    const prev = data.active === true;

    tx.update('admins', targetUid, {
      active,
      updatedAt: SERVER_TIMESTAMP,
    });
    return prev;
  });

  if (!active) {
    await ctx.auth.revokeRefreshTokens(targetUid);
  }

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: active ? 'admin.reactivated' : 'admin.deactivated',
    targetResource: `admins/${targetUid}`,
    result: 'success',
    metadata: { previousActive, active },
  });

  return { uid: targetUid, active };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
