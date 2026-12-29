import {
  createAdminHandler,
  requireActiveAdmin,
  requireStrictBoolean,
  requireValidId,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import type { SupportCollectionName } from '../../cloudflare-lib/supportCollections';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Persists read/unread state on a support case in /supportCases or Android /supportReports
 * for authorized administrators (permission: support.manage). Intentionally skips writing
 * to adminAuditLogs to prevent flooding audit history on routine ticket opens.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'support.manage');
  const caseId = requireValidId(ctx.payload.caseId, 'caseId');
  const read =
    ctx.payload.read === undefined ? true : requireStrictBoolean(ctx.payload.read, 'read');

  const result = await ctx.db.runTransaction(async (tx) => {
    let collectionName: SupportCollectionName = 'supportCases';
    let snap = await tx.get('supportCases', caseId);
    if (!snap.exists || !snap.data) {
      snap = await tx.get('supportReports', caseId);
      if (!snap.exists || !snap.data) {
        throw new ApiError('not-found', 'Support case not found.');
      }
      collectionName = 'supportReports';
    }

    if (read) {
      tx.update(collectionName, caseId, {
        readAt: SERVER_TIMESTAMP,
        readByUid: actor.uid,
        readByName: actor.displayName || actor.email || 'Administrator',
      });
    } else {
      tx.update(collectionName, caseId, {
        readAt: null,
        readByUid: null,
        readByName: null,
      });
    }

    return { collectionName };
  });

  return {
    caseId,
    collection: result.collectionName,
    read,
    readAt: read ? new Date().toISOString() : null,
    readByUid: read ? actor.uid : null,
    readByName: read ? actor.displayName || actor.email || 'Administrator' : null,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
