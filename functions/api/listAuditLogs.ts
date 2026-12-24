import {
  createAdminHandler,
  requireActiveAdmin,
  requireOwner,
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

/** Owner-only read endpoint for /adminAuditLogs. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'audit.view');
  requireOwner(actor);

  const countOnly =
    ctx.payload.countOnly === undefined
      ? false
      : requireStrictBoolean(ctx.payload.countOnly, 'countOnly');

  const totalCount = await ctx.db.count('adminAuditLogs');
  if (countOnly) {
    return { logs: [], totalCount };
  }

  const maxRows = parseLimit(ctx.payload.limit, 100);
  const docs = await ctx.db.list('adminAuditLogs', maxRows);

  const logs = docs
    .map((docSnap) => {
      const data = docSnap.data ?? {};
      return {
        eventId: typeof data.eventId === 'string' ? data.eventId : docSnap.id,
        actorUid: typeof data.actorUid === 'string' ? data.actorUid : 'unknown',
        actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : undefined,
        actorRole:
          data.actorRole === 'owner' || data.actorRole === 'support' ? data.actorRole : 'system',
        action: typeof data.action === 'string' ? data.action : 'unknown_action',
        targetResource: typeof data.targetResource === 'string' ? data.targetResource : 'unknown',
        result: data.result === 'denied' || data.result === 'failure' ? data.result : 'success',
        metadata:
          typeof data.metadata === 'object' && data.metadata !== null
            ? (data.metadata as Record<string, unknown>)
            : undefined,
        timestamp: toIso(data.timestamp),
      };
    })
    .sort((a, b) => {
      const aTime = a.timestamp ? Date.parse(a.timestamp) : 0;
      const bTime = b.timestamp ? Date.parse(b.timestamp) : 0;
      return bTime - aTime;
    });

  return { logs, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
