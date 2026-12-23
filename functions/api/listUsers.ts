import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
} from '../../cloudflare-lib/adminCore';
import { ApiError } from '../../cloudflare-lib/types';

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

function parseLimit(raw: unknown, fallback = 100): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 200) {
    throw new ApiError('invalid-argument', 'limit must be an integer between 1 and 200.');
  }
  return raw;
}

/**
 * Owner-only read endpoint for safe /users account metadata.
 * Strictly excludes PINs, PIN hashes, auth secrets, private habit payloads,
 * and local device app lists. Keeps Firestore /users list rule locked.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'users.view');
  requireOwner(actor);

  const countOnly =
    ctx.payload.countOnly === undefined
      ? false
      : requireStrictBoolean(ctx.payload.countOnly, 'countOnly');

  const totalCount = await ctx.db.count('users');
  if (countOnly) {
    return { users: [], totalCount };
  }

  const maxRows = parseLimit(ctx.payload.limit, 100);
  const docs = await ctx.db.list('users', maxRows);

  const users = docs.map((docSnap) => {
    const d = docSnap.data ?? {};
    return {
      uid: docSnap.id,
      displayName:
        typeof d.displayName === 'string'
          ? d.displayName
          : typeof d.name === 'string'
            ? d.name
            : null,
      email: typeof d.email === 'string' ? d.email : null,
      provider:
        typeof d.authProvider === 'string'
          ? d.authProvider
          : typeof d.provider === 'string'
            ? d.provider
            : 'Firebase Auth',
      status:
        d.disabled === true || d.status === 'suspended'
          ? 'suspended'
          : d.status === 'active'
            ? 'active'
            : 'unknown',
      subscriptionTier:
        typeof d.subscriptionTier === 'string'
          ? d.subscriptionTier
          : typeof d.plan === 'string'
            ? d.plan
            : null,
      createdAt: toIsoString(d.createdAt),
      lastActiveAt: toIsoString(d.lastActiveAt ?? d.lastSeenAt ?? d.updatedAt),
      sourceCollection: 'users',
    };
  });

  return { users, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
