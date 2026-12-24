import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
  requireValidId,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { ApiError } from '../../cloudflare-lib/types';

/** Owner-only endpoint to cancel and delete a pending Support Administrator invite. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const inviteId = requireValidId(ctx.payload.inviteId, 'inviteId');
  const existing = await ctx.db.get('adminInvites', inviteId);
  if (!existing.exists || !existing.data) {
    throw new ApiError('not-found', 'Invite record was not found.');
  }
  if (existing.data.status !== 'pending') {
    throw new ApiError('failed-precondition', 'Only pending invites can be cancelled.');
  }

  const email = typeof existing.data.email === 'string' ? existing.data.email : '';
  await ctx.db.delete('adminInvites', inviteId);

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.support_invite_revoked',
    targetResource: `adminInvites/${inviteId}`,
    result: 'success',
    metadata: { email },
  });

  return { inviteId, cancelled: true };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
