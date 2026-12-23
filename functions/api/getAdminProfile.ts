import {
  createAdminHandler,
  requireActiveAdmin,
  requireStrictBoolean,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { LOGIN_AUDIT_THROTTLE_MS } from '../../cloudflare-lib/types';

/** 1. Verify current caller and return server-trusted admin profile. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin, lastLoginMs } = await requireActiveAdmin(ctx);

  const forceRecord =
    ctx.payload.recordLogin === undefined
      ? false
      : requireStrictBoolean(ctx.payload.recordLogin, 'recordLogin');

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

  return admin;
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
