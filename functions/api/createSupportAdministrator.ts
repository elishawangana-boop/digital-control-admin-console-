import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireString,
  requireSupportPermissions,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { sha256Hex } from '../../cloudflare-lib/crypto';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, EMAIL_PATTERN } from '../../cloudflare-lib/types';

/**
 * 2. Create a least-privilege Support Administrator (NEVER grants admin: true, never overwrites).
 * If the invited person has not signed in with Google yet, creates a deterministic pending
 * invite in /adminInvites that activates automatically on their first verified Google sign-in.
 */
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

  // Path A: User has NOT signed in yet -> create atomic pending invite in /adminInvites.
  if (!targetUser) {
    const inviteId = `inv_${(await sha256Hex(email)).slice(0, 32)}`;

    await ctx.db.runTransaction(async (tx) => {
      const existingInvite = await tx.get('adminInvites', inviteId);
      if (existingInvite.exists && existingInvite.data?.status === 'pending') {
        throw new ApiError(
          'already-exists',
          'A pending Support invite already exists for this email address.'
        );
      }
      if (existingInvite.exists) {
        tx.update('adminInvites', inviteId, {
          email,
          displayName,
          role: 'support',
          permissions,
          status: 'pending',
          createdBy: actor.uid,
          acceptedByUid: null,
          acceptedAt: null,
          updatedAt: SERVER_TIMESTAMP,
        });
      } else {
        tx.create('adminInvites', inviteId, {
          inviteId,
          email,
          displayName,
          role: 'support',
          permissions,
          status: 'pending',
          createdBy: actor.uid,
          acceptedByUid: null,
          acceptedAt: null,
          createdAt: SERVER_TIMESTAMP,
          updatedAt: SERVER_TIMESTAMP,
        });
      }
    });

    await writeAuditLog(ctx.db, {
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'admin.support_invited',
      targetResource: `adminInvites/${inviteId}`,
      result: 'success',
      metadata: { email, permissions },
    });

    return {
      status: 'invited',
      inviteId,
      email,
      displayName,
      role: 'support',
      permissions,
    };
  }

  // Path B: User already exists in Firebase Auth -> activate immediately in /admins/{uid}.
  if (targetUser.disabled) {
    throw new ApiError('failed-precondition', 'Target Firebase Auth account is disabled.');
  }
  if (!targetUser.emailVerified) {
    throw new ApiError(
      'failed-precondition',
      'Target user must have a verified email address before receiving Support access.'
    );
  }

  const inviteId = `inv_${(await sha256Hex(email)).slice(0, 32)}`;

  await ctx.db.runTransaction(async (tx) => {
    const existing = await tx.get('admins', targetUser.uid);
    if (existing.exists) {
      const existingRole = String(existing.data?.role ?? 'unknown');
      throw new ApiError(
        'already-exists',
        `An administrator record already exists for this account (role: ${existingRole}). Refusing overwrite.`
      );
    }

    const existingInvite = await tx.get('adminInvites', inviteId);
    if (existingInvite.exists && existingInvite.data?.status === 'pending') {
      tx.update('adminInvites', inviteId, {
        status: 'accepted',
        acceptedByUid: targetUser.uid,
        acceptedAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      });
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

  return { status: 'active', uid: targetUser.uid, role: 'support', permissions };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
