import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireString,
  requireSupportPermissions,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, EMAIL_PATTERN } from '../../cloudflare-lib/types';

/** 2. Create a least-privilege Support Administrator (NEVER grants admin: true, never overwrites). */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const email = requireString(ctx.payload.email, 'email', 3, 254).toLowerCase();
  const displayName = requireString(ctx.payload.displayName, 'displayName', 1, 100);
  const permissions = requireSupportPermissions(ctx.payload.permissions);

  if (!EMAIL_PATTERN.test(email)) {
    throw new ApiError('invalid-argument', 'Valid email address required.');
  }

  const targetUser = await ctx.auth.getUserByEmail(email);
  if (!targetUser) {
    throw new ApiError(
      'not-found',
      'No Firebase Auth account exists for that email yet. Ask the user to sign in once with Google first.'
    );
  }
  if (targetUser.disabled) {
    throw new ApiError('failed-precondition', 'Target Firebase Auth account is disabled.');
  }
  if (!targetUser.emailVerified) {
    throw new ApiError(
      'failed-precondition',
      'Target user must have a verified email address before receiving Support access.'
    );
  }

  await ctx.db.runTransaction(async (tx) => {
    const existing = await tx.get('admins', targetUser.uid);
    if (existing.exists) {
      const existingRole = String(existing.data?.role ?? 'unknown');
      throw new ApiError(
        'already-exists',
        `An administrator record already exists for this account (role: ${existingRole}). Refusing overwrite.`
      );
    }

    tx.create('admins', targetUser.uid, {
      uid: targetUser.uid,
      email,
      displayName,
      role: 'support',
      active: true,
      permissions,
      createdBy: actor.uid,
      createdAt: SERVER_TIMESTAMP,
      updatedAt: SERVER_TIMESTAMP,
    });
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.support_created',
    targetResource: `admins/${targetUser.uid}`,
    result: 'success',
    metadata: { email, permissions },
  });

  return { uid: targetUser.uid, role: 'support', permissions };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
