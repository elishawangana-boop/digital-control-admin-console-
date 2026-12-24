import {
  createAdminHandler,
  requireActiveAdmin,
  requireStrictBoolean,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { sha256Hex } from '../../cloudflare-lib/crypto';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import {
  ApiError,
  LOGIN_AUDIT_THROTTLE_MS,
  SUPPORT_ALLOWED_PERMISSIONS,
  type PermissionKey,
  type VerifiedAdmin,
} from '../../cloudflare-lib/types';

/**
 * 1. Verify current caller and return server-trusted admin profile.
 * If the caller has no /admins/{uid} record yet but has a pending Owner-created
 * Support invite matching their verified Google email, atomically activates it
 * with strictly sanitized Support-only permissions.
 */
const endpoint = createAdminHandler(async (ctx) => {
  let admin: VerifiedAdmin;
  let lastLoginMs: number | null = null;
  let activatedFromInvite = false;

  try {
    const verified = await requireActiveAdmin(ctx);
    admin = verified.admin;
    lastLoginMs = verified.lastLoginMs;
  } catch (error) {
    const canTryInvite =
      error instanceof ApiError &&
      error.code === 'permission-denied' &&
      ctx.token.emailVerified &&
      typeof ctx.token.email === 'string' &&
      ctx.token.email.trim().length > 0;

    if (!canTryInvite) {
      throw error;
    }

    const email = ctx.token.email.trim().toLowerCase();
    const inviteId = `inv_${(await sha256Hex(email)).slice(0, 32)}`;

    const claimed = await ctx.db.runTransaction<VerifiedAdmin | null>(async (tx) => {
      const existingAdmin = await tx.get('admins', ctx.token.uid);
      if (existingAdmin.exists) {
        return null;
      }

      const inviteSnap = await tx.get('adminInvites', inviteId);
      if (!inviteSnap.exists || !inviteSnap.data) {
        return null;
      }

      const invite = inviteSnap.data;
      if (
        invite.status !== 'pending' ||
        invite.role !== 'support' ||
        typeof invite.email !== 'string' ||
        invite.email.trim().toLowerCase() !== email
      ) {
        return null;
      }

      const permissions: PermissionKey[] = Array.isArray(invite.permissions)
        ? Array.from(
            new Set(
              invite.permissions.filter(
                (p): p is PermissionKey =>
                  typeof p === 'string' && SUPPORT_ALLOWED_PERMISSIONS.has(p as PermissionKey)
              )
            )
          )
        : [];
      if (permissions.length === 0) {
        return null;
      }

      const displayName =
        typeof invite.displayName === 'string' && invite.displayName.trim()
          ? invite.displayName.trim().slice(0, 100)
          : 'Support Administrator';
      const createdBy = typeof invite.createdBy === 'string' ? invite.createdBy : null;

      tx.create('admins', ctx.token.uid, {
        uid: ctx.token.uid,
        email,
        displayName,
        role: 'support',
        active: true,
        permissions,
        createdBy,
        createdAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
        lastLoginAt: SERVER_TIMESTAMP,
      });

      tx.update('adminInvites', inviteId, {
        status: 'accepted',
        acceptedByUid: ctx.token.uid,
        acceptedAt: SERVER_TIMESTAMP,
        updatedAt: SERVER_TIMESTAMP,
      });

      return {
        uid: ctx.token.uid,
        email,
        displayName,
        role: 'support',
        active: true,
        permissions,
      };
    });

    if (!claimed) {
      throw error;
    }

    await writeAuditLog(ctx.db, {
      actorUid: claimed.uid,
      actorEmail: claimed.email,
      actorRole: claimed.role,
      action: 'admin.support_invite_accepted',
      targetResource: `admins/${claimed.uid}`,
      result: 'success',
      metadata: { inviteId, email: claimed.email, permissions: claimed.permissions },
    });

    admin = claimed;
    activatedFromInvite = true;
  }

  const forceRecord =
    ctx.payload.recordLogin === undefined
      ? false
      : requireStrictBoolean(ctx.payload.recordLogin, 'recordLogin');

  if (!activatedFromInvite) {
    const isStale = lastLoginMs === null || Date.now() - lastLoginMs > LOGIN_AUDIT_THROTTLE_MS;
    if (forceRecord || isStale) {
      await ctx.db.update('admins', admin.uid, {
        lastLoginAt: SERVER_TIMESTAMP,
      });
      await writeAuditLog(ctx.db, {
        actorUid: admin.uid,
        actorEmail: admin.email,
        actorRole: admin.role,
        action: 'admin.login_verified',
        targetResource: `admins/${admin.uid}`,
        result: 'success',
      });
    }
  }

  return admin;
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
