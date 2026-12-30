import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireStrictBoolean,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import {
  extractTargetUserId,
  normalizeSupportStatus,
  parseActiveOverrideSummary,
} from '../../cloudflare-lib/supportCollections';
import { ApiError, ID_PATTERN } from '../../cloudflare-lib/types';

/**
 * Revokes an ACTIVE Strict Mode Override directly in Firestore (Spark-plan):
 *   1. Updates /users/{targetUid}/strictOverrides/{overrideId} -> REVOKED
 *   2. Updates /supportReports/{caseId}.activeOverrideSummary -> REVOKED
 *   3. Optionally appends a revocation audit reply in replies[]
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'support.manage');

  const caseId = requireValidId(ctx.payload.caseId, 'caseId');
  const requestedOverrideId = optionalString(ctx.payload.overrideId, 'overrideId', 128);
  const appendReply =
    ctx.payload.appendReply === undefined
      ? true
      : requireStrictBoolean(ctx.payload.appendReply, 'appendReply');

  const txResult = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get('supportReports', caseId);
    if (!snap.exists || !snap.data) {
      throw new ApiError('not-found', 'Android support report not found.');
    }

    const existing = snap.data;
    const previousStatus = normalizeSupportStatus(existing.status);
    if (previousStatus === 'closed' && actor.role !== 'owner') {
      throw new ApiError(
        'failed-precondition',
        'Closed tickets cannot be modified without Owner Administrator access.'
      );
    }

    const targetUid = extractTargetUserId(existing);
    if (!targetUid || !ID_PATTERN.test(targetUid)) {
      throw new ApiError('failed-precondition', 'This ticket is missing a valid user ID.');
    }

    const existingSummary = parseActiveOverrideSummary(existing.activeOverrideSummary);
    const overrideId = requestedOverrideId?.trim() || existingSummary?.overrideId || '';
    if (!overrideId || !ID_PATTERN.test(overrideId)) {
      throw new ApiError('failed-precondition', 'No active Strict Mode override found on this ticket.');
    }

    const overrideSnap = await tx.getSubdocument('users', targetUid, 'strictOverrides', overrideId);
    if (!overrideSnap.exists || !overrideSnap.data) {
      throw new ApiError('not-found', 'Override record was not found in /users/{uid}/strictOverrides.');
    }

    const currentOverrideStatus = String(overrideSnap.data.status ?? '').trim().toUpperCase();
    if (currentOverrideStatus !== 'ACTIVE') {
      throw new ApiError(
        'failed-precondition',
        `Only an ACTIVE override can be revoked (current status: ${currentOverrideStatus || 'UNKNOWN'}).`
      );
    }

    const nowMs = Date.now();
    const keyHint =
      (typeof overrideSnap.data.keyHint === 'string' && overrideSnap.data.keyHint.trim()) ||
      existingSummary?.keyHint ||
      'DC-SUP-••••';

    const nextSummary = {
      ...(existingSummary ?? {
        overrideId,
        keyHint,
        expiresAtMillis:
          typeof overrideSnap.data.expiresAtMillis === 'number'
            ? overrideSnap.data.expiresAtMillis
            : 0,
        issuedAtMillis:
          typeof overrideSnap.data.issuedAtMillis === 'number'
            ? overrideSnap.data.issuedAtMillis
            : 0,
      }),
      overrideId,
      status: 'REVOKED' as const,
    };

    const existingReplies = Array.isArray(existing.replies)
      ? existing.replies.filter(
          (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        )
      : [];

    const revokeMessage = `Support revoked the unused Strict Mode override (${keyHint}).`;
    const shouldAppend = appendReply && existingReplies.length < 100;
    const revokeReply = {
      sender: 'Digital Control Support',
      senderRole: 'ADMIN',
      senderId: actor.uid,
      kind: 'TEXT',
      overrideId,
      keyHint,
      message: revokeMessage,
      createdAt: nowMs,
    };

    const reportUpdate: Record<string, unknown> = {
      activeOverrideSummary: nextSummary,
      updatedAt: SERVER_TIMESTAMP,
    };
    if (shouldAppend) {
      reportUpdate.replies = [...existingReplies, revokeReply];
    }

    tx.updateSubdocument('users', targetUid, 'strictOverrides', overrideId, {
      status: 'REVOKED',
      revokedAtMillis: nowMs,
    });
    tx.update('supportReports', caseId, reportUpdate);

    return {
      targetUid,
      overrideId,
      keyHint,
      activeOverrideSummary: nextSummary,
      reply: shouldAppend
        ? {
            id: `rpl_rev_${overrideId}_${nowMs}`,
            senderRole: 'admin' as const,
            senderName: 'Digital Control Support',
            senderId: actor.uid,
            body: revokeMessage,
            kind: 'TEXT' as const,
            overrideId,
            keyHint,
            createdAt: new Date(nowMs).toISOString(),
          }
        : undefined,
    };
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.strict_override_revoked',
    targetResource: `supportReports/${caseId}`,
    result: 'success',
    metadata: {
      overrideId: txResult.overrideId,
      targetUid: txResult.targetUid,
      keyHint: txResult.keyHint,
    },
  });

  return {
    caseId,
    overrideId: txResult.overrideId,
    activeOverrideSummary: txResult.activeOverrideSummary,
    ...(txResult.reply ? { reply: txResult.reply } : {}),
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
