import {
  createAdminHandler,
  requireActiveAdmin,
  requireValidId,
} from '../../cloudflare-lib/adminCore';
import {
  mapSupportDocument,
  type SupportCollectionName,
} from '../../cloudflare-lib/supportCollections';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Fetches the latest snapshot of a single ticket from /supportCases or /supportReports.
 * Used by the Support Centre drawer to keep replies, screenshots, and override status
 * (ACTIVE -> CONSUMED / REVOKED) in sync without requiring client-side admin claims.
 */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx, 'support.manage');
  const caseId = requireValidId(ctx.payload.caseId, 'caseId');

  let collectionName: SupportCollectionName = 'supportCases';
  let snap = await ctx.db.get('supportCases', caseId);
  if (!snap.exists || !snap.data) {
    snap = await ctx.db.get('supportReports', caseId);
    if (!snap.exists || !snap.data) {
      throw new ApiError('not-found', 'Support case not found.');
    }
    collectionName = 'supportReports';
  }

  const mapped = mapSupportDocument(caseId, snap.data, collectionName);
  return { case: mapped };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
