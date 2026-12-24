import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
} from '../../cloudflare-lib/adminCore';

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

/** Owner-only endpoint returning pending Support Administrator pre-invites. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'administrators.manage');
  requireOwner(actor);

  const docs = await ctx.db.list('adminInvites', 100);
  const invites = docs
    .map((docSnap) => {
      const data = docSnap.data ?? {};
      const status = typeof data.status === 'string' ? data.status : '';
      if (status !== 'pending') return null;
      return {
        inviteId: typeof data.inviteId === 'string' ? data.inviteId : docSnap.id,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : 'Support Member',
        role: 'support' as const,
        permissions: Array.isArray(data.permissions)
          ? data.permissions.filter((p): p is string => typeof p === 'string')
          : [],
        status: 'pending' as const,
        createdAt: toIso(data.createdAt ?? data.updatedAt),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return { invites };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
