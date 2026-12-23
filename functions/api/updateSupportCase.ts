import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, VALID_PRIORITIES, VALID_STATUSES } from '../../cloudflare-lib/types';

/** 7. Update support case workflow fields with closed-case lock for Support Admins. */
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

  const auditMeta = await ctx.db.runTransaction(async (tx) => {
    const snap = await tx.get('supportCases', caseId);
    if (!snap.exists || !snap.data) {
      throw new ApiError('not-found', 'Support case not found.');
    }

    const existing = snap.data;
    const previousStatus = String(existing.status ?? 'open');
    const previousPriority = String(existing.priority ?? 'normal');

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
      status,
      priority,
      updatedAt: SERVER_TIMESTAMP,
    };

    if (internalNotes !== undefined) {
      updatePayload.internalNotes = internalNotes;
    }
    if (nextAssignedUid !== undefined) {
      updatePayload.assignedToUid = nextAssignedUid;
    }
    if (nextAssignedName !== undefined) {
      updatePayload.assignedToName = nextAssignedName;
    }

    tx.update('supportCases', caseId, updatePayload);

    return {
      previousStatus,
      status,
      previousPriority,
      priority,
      notesUpdated: internalNotes !== undefined,
      assignedToUid: nextAssignedUid ?? null,
    };
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.case_updated',
    targetResource: `supportCases/${caseId}`,
    result: 'success',
    metadata: auditMeta,
  });

  return { caseId, status, priority };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
