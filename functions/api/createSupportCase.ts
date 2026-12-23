import {
  createAdminHandler,
  ensureUserExists,
  optionalString,
  requireActiveAdmin,
  requireString,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { randomUuid } from '../../cloudflare-lib/crypto';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, EMAIL_PATTERN, VALID_PRIORITIES } from '../../cloudflare-lib/types';

/** 6. Create a validated support case (authorized admins holding `support.manage`). */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'support.manage');

  const userId = requireValidId(ctx.payload.userId, 'userId');
  const userEmail = optionalString(ctx.payload.userEmail, 'userEmail', 254);
  const subject = requireString(ctx.payload.subject, 'subject', 3, 160);
  const description = requireString(ctx.payload.description, 'description', 1, 4000);
  const priority =
    ctx.payload.priority === undefined
      ? 'normal'
      : requireString(ctx.payload.priority, 'priority', 1, 16);

  if (userEmail && userEmail.length > 0 && !EMAIL_PATTERN.test(userEmail)) {
    throw new ApiError('invalid-argument', 'Invalid contact email.');
  }
  if (!VALID_PRIORITIES.has(priority)) {
    throw new ApiError('invalid-argument', 'Invalid priority.');
  }

  await ensureUserExists(ctx, userId);

  const caseId = `case_${randomUuid().replace(/-/g, '').slice(0, 20)}`;
  await ctx.db.create('supportCases', caseId, {
    caseId,
    userId,
    ...(userEmail ? { userEmail } : {}),
    subject,
    description,
    status: 'open',
    priority,
    assignedToUid: actor.uid,
    assignedToName: actor.displayName,
    internalNotes: '',
    createdAt: SERVER_TIMESTAMP,
    updatedAt: SERVER_TIMESTAMP,
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.case_created',
    targetResource: `supportCases/${caseId}`,
    result: 'success',
    metadata: { priority, userId },
  });

  return { caseId };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
