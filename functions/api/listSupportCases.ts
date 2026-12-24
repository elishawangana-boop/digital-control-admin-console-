import {
  createAdminHandler,
  requireActiveAdmin,
  requireStrictBoolean,
} from '../../cloudflare-lib/adminCore';
import { ApiError } from '../../cloudflare-lib/types';

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

function parseLimit(raw: unknown, fallback = 100): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 200) {
    throw new ApiError('invalid-argument', 'limit must be an integer between 1 and 200.');
  }
  return raw;
}

function parseReplies(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      id: typeof item.id === 'string' ? item.id : '',
      senderRole: item.senderRole === 'user' ? 'user' : 'admin',
      senderName: typeof item.senderName === 'string' ? item.senderName : 'Support',
      body: typeof item.body === 'string' ? item.body : '',
      createdAt: toIso(item.createdAt),
    }))
    .filter((item) => item.body.trim().length > 0);
}

/**
 * Reads /supportCases through the server-side backend for authorized Owner and
 * Support Administrators (permission: support.manage). Avoids direct client
 * Firestore rule denials and sorts newest-first without requiring composite indexes.
 */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx, 'support.manage');
  const countOnly =
    ctx.payload.countOnly === undefined
      ? false
      : requireStrictBoolean(ctx.payload.countOnly, 'countOnly');

  const totalCount = await ctx.db.count('supportCases');
  if (countOnly) {
    return { cases: [], totalCount };
  }

  const maxRows = parseLimit(ctx.payload.limit, 100);
  const docs = await ctx.db.list('supportCases', maxRows);

  const cases = docs
    .map((docSnap) => {
      const data = docSnap.data ?? {};
      const status = String(data.status ?? 'open');
      const priority = String(data.priority ?? 'normal');
      return {
        caseId: typeof data.caseId === 'string' ? data.caseId : docSnap.id,
        userId: typeof data.userId === 'string' ? data.userId : '',
        userEmail: typeof data.userEmail === 'string' ? data.userEmail : undefined,
        subject: typeof data.subject === 'string' ? data.subject : 'Untitled case',
        description: typeof data.description === 'string' ? data.description : '',
        status: ['open', 'in_progress', 'waiting_user', 'resolved', 'closed'].includes(status)
          ? status
          : 'open',
        priority: ['low', 'normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
        source: typeof data.source === 'string' ? data.source : undefined,
        assignedToUid: typeof data.assignedToUid === 'string' ? data.assignedToUid : undefined,
        assignedToName: typeof data.assignedToName === 'string' ? data.assignedToName : undefined,
        internalNotes: typeof data.internalNotes === 'string' ? data.internalNotes : undefined,
        replies: parseReplies(data.replies),
        lastReplyText: typeof data.lastReplyText === 'string' ? data.lastReplyText : undefined,
        lastReplyAt: toIso(data.lastReplyAt),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt ?? data.createdAt),
      };
    })
    .sort((a, b) => {
      const aTime = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const bTime = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      return bTime - aTime;
    });

  return { cases, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
