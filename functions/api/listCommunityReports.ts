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
 * Owner-only read endpoint for /communityReports summaries.
 * Keeps Firestore /communityReports rules strictly locked against direct client reads.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'analytics.view');
  requireOwner(actor);

  const countOnly =
    ctx.payload.countOnly === undefined
      ? false
      : requireStrictBoolean(ctx.payload.countOnly, 'countOnly');

  const totalCount = await ctx.db.count('communityReports');
  if (countOnly) {
    return { reports: [], totalCount };
  }

  const maxRows = parseLimit(ctx.payload.limit, 100);
  const docs = await ctx.db.list('communityReports', maxRows);

  const reports = docs.map((docSnap) => {
    const data = docSnap.data ?? {};
    return {
      id: docSnap.id,
      reason: typeof data.reason === 'string' ? data.reason : undefined,
      status: typeof data.status === 'string' ? data.status : undefined,
      targetType:
        typeof data.targetType === 'string'
          ? data.targetType
          : typeof data.type === 'string'
            ? data.type
            : typeof data.postId === 'string'
              ? 'community_post'
              : undefined,
      createdAt: toIsoString(data.createdAt),
    };
  });

  return { reports, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
