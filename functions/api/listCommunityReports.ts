import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
} from '../../cloudflare-lib/adminCore';
import { mapCommunityReport } from '../../cloudflare-lib/community';
import { ApiError } from '../../cloudflare-lib/types';

function parseLimit(raw: unknown, fallback = 100): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 200) {
    throw new ApiError('invalid-argument', 'limit must be an integer between 1 and 200.');
  }
  return raw;
}

/**
 * Owner-only read endpoint for /communityReports supporting POST & COMMENT targets,
 * all 9 report reasons with legacy mapping, normalized statuses, decisionNote,
 * and moderationHistory (zero email addresses exposed).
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

  const reports = docs
    .map((docSnap) => mapCommunityReport(docSnap.id, docSnap.data ?? {}))
    .sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return tb - ta;
    });

  return { reports, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
