import { createAuthenticatedUserHandler } from '../../cloudflare-lib/adminCore';

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

/**
 * Authenticated Android user endpoint returning ONLY the signed-in user's own
 * support tickets and admin replies (strips internalNotes & admin UIDs).
 */
const endpoint = createAuthenticatedUserHandler(async (ctx) => {
  const docs = await ctx.db.queryByEquals('supportCases', 'userId', ctx.token.uid, 50);

  const tickets = docs
    .map((docSnap) => {
      const data = docSnap.data ?? {};
      const replies = Array.isArray(data.replies)
        ? data.replies
            .filter(
              (item): item is Record<string, unknown> =>
                typeof item === 'object' && item !== null
            )
            .map((item) => ({
              id: typeof item.id === 'string' ? item.id : '',
              senderRole: item.senderRole === 'user' ? 'user' : 'admin',
              senderName: typeof item.senderName === 'string' ? item.senderName : 'Support Team',
              body: typeof item.body === 'string' ? item.body : '',
              createdAt: toIso(item.createdAt),
            }))
            .filter((item) => item.body.trim().length > 0)
        : [];

      return {
        caseId: typeof data.caseId === 'string' ? data.caseId : docSnap.id,
        subject: typeof data.subject === 'string' ? data.subject : 'Support request',
        description: typeof data.description === 'string' ? data.description : '',
        status: typeof data.status === 'string' ? data.status : 'open',
        priority: typeof data.priority === 'string' ? data.priority : 'normal',
        replies,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt ?? data.createdAt),
      };
    })
    .sort((a, b) => {
      const aTime = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const bTime = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      return bTime - aTime;
    });

  return { tickets };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
