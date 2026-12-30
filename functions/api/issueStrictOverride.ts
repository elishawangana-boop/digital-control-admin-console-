import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import {
  buildOverrideIssuedMessage,
  computeOverrideKeyHash,
  computeOverrideKeyHint,
  generateOverrideId,
  generateOverrideKey,
  OVERRIDE_TTL_MS,
  randomSaltHex,
} from '../../cloudflare-lib/strictOverride';
import {
  extractTargetUserId,
  normalizeSupportStatus,
  toAndroidReportStatus,
} from '../../cloudflare-lib/supportCollections';
import { ApiError, ID_PATTERN } from '../../cloudflare-lib/types';

/**
 * Issues a single-use 24-hour Strict Mode Override directly in Firestore (Spark-plan,
 * zero Cloud Functions required). Key generation and salted SHA-256 hashing match
 * Android SupportOverridePolicy.kt bit-for-bit.
 */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'support.manage');

  const caseId = requireValidId(ctx.payload.caseId, 'caseId');
  const rawReason = optionalString(ctx.payload.reason, 'reason', 240);
  const cleanReason =
    rawReason && rawReason.trim().length > 0
      ? rawReason.trim().slice(0, 240)
      : 'Manual support recovery override';

  const issuedBy = (actor.email || actor.uid || 'support').slice(0, 80);

  const txResult = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get('supportReports', caseId);
    if (!snap.exists || !snap.data) {
      throw new ApiError(
        'not-found',
        'Android support report not found. Overrides can only be issued on /supportReports tickets.'
      );
    }

    const existing = snap.data;
    const previousStatus = normalizeSupportStatus(existing.status);
    if (previousStatus === 'closed' && actor.role !== 'owner') {
      throw new ApiError(
        'failed-precondition',
        'Closed tickets cannot receive new overrides without Owner Administrator access.'
      );
    }

    const targetUid = extractTargetUserId(existing);
    if (!targetUid || !ID_PATTERN.test(targetUid)) {
      throw new ApiError(
        'failed-precondition',
        'This ticket is missing a valid reporterId / userId.'
      );
    }

    const existingReplies = Array.isArray(existing.replies)
      ? existing.replies.filter(
          (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        )
      : [];
    if (existingReplies.length >= 100) {
      throw new ApiError(
        'failed-precondition',
        'This support ticket has reached the maximum reply limit (100).'
      );
    }

    const nowMs = Date.now();
    const expiresAtMillis = nowMs + OVERRIDE_TTL_MS;
    const overrideId = generateOverrideId();
    const plainKey = generateOverrideKey();
    const keyHint = computeOverrideKeyHint(plainKey);
    const saltHex = randomSaltHex(16);
    const keyHash = await computeOverrideKeyHash({
      saltHex,
      targetUid,
      overrideId,
      plainKey,
    });

    const overrideDoc: Record<string, unknown> = {
      overrideId,
      userId: targetUid,
      ticketId: caseId,
      status: 'ACTIVE',
      keyHash,
      keyHint,
      reason: cleanReason,
      issuedBy,
      issuedAtMillis: nowMs,
      expiresAtMillis,
      issuedAt: SERVER_TIMESTAMP,
      consumedAtMillis: null,
      consumedVia: null,
      failedAttempts: 0,
    };

    const activeOverrideSummary = {
      overrideId,
      status: 'ACTIVE' as const,
      keyHint,
      expiresAtMillis,
      issuedAtMillis: nowMs,
    };

    const issuedMessage = buildOverrideIssuedMessage(plainKey);
    const issuedReply = {
      sender: 'Digital Control Support',
      senderRole: 'ADMIN',
      senderId: actor.uid,
      kind: 'STRICT_OVERRIDE_ISSUED',
      overrideId,
      expiresAtMillis,
      keyHint,
      message: issuedMessage,
      createdAt: nowMs,
    };

    const currentAndroidStatus = toAndroidReportStatus(previousStatus);
    const nextAndroidStatus = currentAndroidStatus === 'OPEN' ? 'IN_PROGRESS' : currentAndroidStatus;
    const nextNormalizedStatus = normalizeSupportStatus(nextAndroidStatus);

    tx.createSubdocument('users', targetUid, 'strictOverrides', overrideId, overrideDoc);
    tx.update('supportReports', caseId, {
      status: nextAndroidStatus,
      activeOverrideSummary,
      replies: [...existingReplies, issuedReply],
      updatedAt: SERVER_TIMESTAMP,
    });

    return {
      targetUid,
      overrideId,
      plainKey,
      keyHint,
      issuedAtMillis: nowMs,
      expiresAtMillis,
      activeOverrideSummary,
      nextNormalizedStatus,
      reply: {
        id: `rpl_ovr_${overrideId}`,
        senderRole: 'admin' as const,
        senderName: 'Digital Control Support',
        senderId: actor.uid,
        body: issuedMessage,
        kind: 'STRICT_OVERRIDE_ISSUED' as const,
        overrideId,
        expiresAtMillis,
        keyHint,
        createdAt: new Date(nowMs).toISOString(),
      },
    };
  });

  // Never store plainKey or keyHash inside audit logs.
  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.strict_override_issued',
    targetResource: `supportReports/${caseId}`,
    result: 'success',
    metadata: {
      overrideId: txResult.overrideId,
      targetUid: txResult.targetUid,
      keyHint: txResult.keyHint,
      expiresAtMillis: txResult.expiresAtMillis,
    },
  });

  return {
    caseId,
    overrideId: txResult.overrideId,
    plainKey: txResult.plainKey,
    keyHint: txResult.keyHint,
    issuedAtMillis: txResult.issuedAtMillis,
    expiresAtMillis: txResult.expiresAtMillis,
    activeOverrideSummary: txResult.activeOverrideSummary,
    status: txResult.nextNormalizedStatus,
    reply: txResult.reply,
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
