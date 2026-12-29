import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import {
  normalizeSupportPriority,
  normalizeSupportStatus,
  toAndroidReportStatus,
  type SupportCollectionName,
} from '../../cloudflare-lib/supportCollections';
import { ApiError, VALID_PRIORITIES, VALID_STATUSES } from '../../cloudflare-lib/types';

/** 7. Update support case workflow fields across /supportCases and Android /supportReports. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'support.manage');

  const caseId = requireValidId(ctx.payload.caseId, 'caseId');
  const status = requireString(ctx.payload.status, 'status', 1, 32);
  const priority = requireString(ctx.payload.priority, 'priority', 1, 16);
  const internalNotes = optionalString(ctx.payload.internalNotes, 'internalNotes', 4000);
  const assignedToUid =
    ctx.payload.assignedToUid === undefined
      ? undefined
      : requireValidId(ctx.payload.assignedToUid, 'assignedToUid');
  const assignedToName = optionalString(ctx.payload.assignedToName, 'assignedToName', 100);

  if (!VALID_STATUSES.has(status) || !VALID_PRIORITIES.has(priority)) {
    throw new ApiError('invalid-argument', 'Invalid status or priority.');
  }

  const auditResult = await ctx.db.runTransaction(async (tx) => {
    let collectionName: SupportCollectionName = 'supportCases';
    let snap = await tx.get('supportCases', caseId);
    if (!snap.exists || !snap.data) {
      snap = await tx.get('supportReports', caseId);
      if (!snap.exists || !snap.data) {
        throw new ApiError('not-found', 'Support case not found.');
      }
      collectionName = 'supportReports';
    }

    const existing = snap.data;
    const previousStatus = normalizeSupportStatus(existing.status);
    const previousPriority = normalizeSupportPriority(existing.priority ?? existing.severity);

    if (previousStatus === 'closed' && actor.role !== 'owner') {
      throw new ApiError(
        'failed-precondition',
        'Closed support cases can only be reopened or modified by the Owner Administrator.'
      );
    }

    let nextAssignedUid =
      typeof existing.assignedToUid === 'string' ? existing.assignedToUid : undefined;
    let nextAssignedName =
      typeof existing.assignedToName === 'string' ? existing.assignedToName : undefined;

    if (assignedToUid !== undefined) {
      if (actor.role !== 'owner' && assignedToUid !== actor.uid) {
        throw new ApiError(
          'permission-denied',
          'Support Administrators can only assign cases to themselves.'
        );
      }
      nextAssignedUid = assignedToUid;
      nextAssignedName =
        assignedToName && assignedToName.length > 0
          ? assignedToName
          : assignedToUid === actor.uid
            ? actor.displayName
            : nextAssignedName;
    }

    const updatePayload: Record<string, unknown> = {
      status: collectionName === 'supportReports' ? toAndroidReportStatus(status) : status,
      priority,
      updatedAt: SERVER_TIMESTAMP,
      readAt: SERVER_TIMESTAMP,
      readByUid: actor.uid,
      readByName: actor.displayName || actor.email || 'Administrator',
    };

    if (internalNotes !== undefined) {
      if (collectionName === 'supportReports') {
        updatePayload.adminNote = internalNotes;
      } else {
        updatePayload.internalNotes = internalNotes;
      }
    }
    if (nextAssignedUid !== undefined) {
      updatePayload.assignedToUid = nextAssignedUid;
    }
    if (nextAssignedName !== undefined) {
      updatePayload.assignedToName = nextAssignedName;
    }

    tx.update(collectionName, caseId, updatePayload);

    return {
      collectionName,
      metadata: {
        previousStatus,
        status,
        previousPriority,
        priority,
        notesUpdated: internalNotes !== undefined,
        assignedToUid: nextAssignedUid ?? null,
      },
    };
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.case_updated',
    targetResource: `${auditResult.collectionName}/${caseId}`,
    result: 'success',
    metadata: auditResult.metadata,
  });

  return { caseId, status, priority };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
