import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireSupportPermissions,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError } from '../../cloudflare-lib/types';

/** 3. Update permissions for an existing Support Administrator. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const targetUid = requireValidId(ctx.payload.targetUid, 'targetUid');
  const permissions = requireSupportPermissions(ctx.payload.permissions);

  if (targetUid === actor.uid) {
    throw new ApiError('failed-precondition', 'Owner cannot modify their own permissions.');
  }

  const previousPermissions = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get('admins', targetUid);
    if (!snap.exists || !snap.data) {
      throw new ApiError('not-found', 'Administrator record not found.');
    }
    const data = snap.data;
    if (data.role === 'owner') {
      throw new ApiError('failed-precondition', 'Cannot modify singleton Owner permissions.');
    }
    if (data.role !== 'support') {
      throw new ApiError('failed-precondition', 'Administrator record has an unsupported role.');
    }
    const prev = Array.isArray(data.permissions)
      ? data.permissions.filter((p): p is string => typeof p === 'string')
      : [];

    tx.update('admins', targetUid, {
      permissions,
      updatedAt: SERVER_TIMESTAMP,
    });
    return prev;
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.permissions_updated',
    targetResource: `admins/${targetUid}`,
    result: 'success',
    metadata: { previousPermissions, permissions },
  });

  return { uid: targetUid, permissions };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
