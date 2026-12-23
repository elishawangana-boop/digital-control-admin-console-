import {
  createAuthenticatedUserHandler,
  requireString,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { sha256Hex } from '../../cloudflare-lib/crypto';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError } from '../../cloudflare-lib/types';

/**
 * Authenticated Android user endpoint for submitting an in-app "Contact Support" request.
 * Derives userId and userEmail strictly from the verified Firebase ID token and checks
 * supportSubmissionEnabled in /appConfiguration/global.
 */
const endpoint = createAuthenticatedUserHandler(async (ctx) => {
  const configSnap = await ctx.db.get('appConfiguration', 'global');
  if (configSnap.exists && configSnap.data?.supportSubmissionEnabled === false) {
    throw new ApiError(
      'failed-precondition',
      'Support submissions are temporarily paused. Please try again later.'
    );
  }

  const subject = requireString(ctx.payload.subject, 'subject', 3, 160);
  const description = requireString(ctx.payload.description, 'description', 5, 4000);

  const hourBucket = new Date().toISOString().slice(0, 13);
  const dedupHash = (
    await sha256Hex(`android|${ctx.token.uid}|${subject}|${description}|${hourBucket}`)
  ).slice(0, 20);
  const caseId = `case_${dedupHash}`;

  try {
    await ctx.db.create('supportCases', caseId, {
      caseId,
      userId: ctx.token.uid,
      userEmail: typeof ctx.token.email === 'string' ? ctx.token.email : '',
      subject,
      description,
      status: 'open',
      priority: 'normal',
      source: 'android_app',
      assignedTo: null,
      notes: '',
      createdBy: ctx.token.uid,
      createdAt: SERVER_TIMESTAMP,
      updatedAt: SERVER_TIMESTAMP,
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === 'already-exists') {
      throw new ApiError(
        'already-exists',
        'You already submitted this exact support request within the last hour.'
      );
    }
    throw error;
  }

  await writeAuditLog(ctx.db, {
    actorUid: ctx.token.uid,
    actorEmail: typeof ctx.token.email === 'string' ? ctx.token.email : undefined,
    actorRole: 'system',
    action: 'support.user_ticket_submitted',
    targetResource: `supportCases/${caseId}`,
    result: 'success',
    metadata: { source: 'android_app' },
  });

  return { caseId, status: 'open' };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
