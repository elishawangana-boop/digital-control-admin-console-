import {
  createAdminHandler,
  requireActiveAdmin,
  requireStrictBoolean,
} from '../../cloudflare-lib/adminCore';
import { mapSupportDocument } from '../../cloudflare-lib/supportCollections';
import { ApiError } from '../../cloudflare-lib/types';

function parseLimit(raw: unknown, fallback = 100): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 200) {
    throw new ApiError('invalid-argument', 'limit must be an integer between 1 and 200.');
  }
  return raw;
}

/**
 * Reads both /supportCases (Web Console schema) and /supportReports (Android app schema)
 * through the server-side backend for authorized Owner and Support Administrators
 * (permission: support.manage). Avoids direct client Firestore rule denials and sorts
 * newest-first without requiring composite indexes or browser custom claims.
 */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx, 'support.manage');
  const countOnly =
    ctx.payload.countOnly === undefined
      ? false
      : requireStrictBoolean(ctx.payload.countOnly, 'countOnly');

  const [caseCount, reportCount] = await Promise.all([
    ctx.db.count('supportCases'),
    ctx.db.count('supportReports'),
  ]);
  const totalCount = caseCount + reportCount;
  if (countOnly) {
    return { cases: [], totalCount };
  }

  const maxRows = parseLimit(ctx.payload.limit, 100);
  const [caseDocs, reportDocs] = await Promise.all([
    ctx.db.list('supportCases', maxRows),
    ctx.db.list('supportReports', maxRows),
  ]);

  const seenIds = new Set<string>();
  const combined = [];

  for (const docSnap of caseDocs) {
    const mapped = mapSupportDocument(docSnap.id, docSnap.data ?? {}, 'supportCases');
    seenIds.add(mapped.caseId);
    combined.push(mapped);
  }

  for (const docSnap of reportDocs) {
    const mapped = mapSupportDocument(docSnap.id, docSnap.data ?? {}, 'supportReports');
    if (seenIds.has(mapped.caseId)) continue;
    seenIds.add(mapped.caseId);
    combined.push(mapped);
  }

  const cases = combined
    .sort((a, b) => {
      const aTime = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const bTime = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      return bTime - aTime;
    })
    .slice(0, maxRows);

  return { cases, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
