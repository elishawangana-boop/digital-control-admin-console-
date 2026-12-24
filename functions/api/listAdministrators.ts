import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
} from '../../cloudflare-lib/adminCore';
import {
  ALL_PERMISSION_KEYS,
  SUPPORT_ALLOWED_PERMISSIONS,
  type PermissionKey,
} from '../../cloudflare-lib/types';

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

/** Owner-only read endpoint for /admins registry. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const docs = await ctx.db.list('admins', 100);
  const administrators = docs
    .map((docSnap) => {
      const data = docSnap.data ?? {};
      if (data.role !== 'owner' && data.role !== 'support') return null;
      if (typeof data.uid === 'string' && data.uid !== docSnap.id) return null;
      const role = data.role;
      const permissions: PermissionKey[] = Array.isArray(data.permissions)
        ? data.permissions.filter(
            (p): p is PermissionKey =>
              typeof p === 'string' &&
              ALL_PERMISSION_KEYS.has(p as PermissionKey) &&
              (role === 'owner' || SUPPORT_ALLOWED_PERMISSIONS.has(p as PermissionKey))
          )
        : [];
      return {
        uid: docSnap.id,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : 'Administrator',
        role,
        active: data.active === true,
        permissions,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
        createdBy: typeof data.createdBy === 'string' ? data.createdBy : null,
        lastLoginAt: toIso(data.lastLoginAt),
        verificationSource: 'callable_function' as const,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return { administrators };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
