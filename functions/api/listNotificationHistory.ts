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

function parseLimit(raw: unknown, fallback = 50): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 200) {
    throw new ApiError('invalid-argument', 'limit must be an integer between 1 and 200.');
  }
  return raw;
}

/** Authorized read endpoint for /notificationHistory (permission: notifications.manage). */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx, 'notifications.manage');

  const countOnly =
    ctx.payload.countOnly === undefined
      ? false
      : requireStrictBoolean(ctx.payload.countOnly, 'countOnly');

  const totalCount = await ctx.db.count('notificationHistory');
  if (countOnly) {
    return { notifications: [], totalCount };
  }

  const maxRows = parseLimit(ctx.payload.limit, 50);
  const docs = await ctx.db.list('notificationHistory', maxRows);

  const notifications = docs
    .map((docSnap) => {
      const data = docSnap.data ?? {};
      const source = String(data.source ?? 'admin_announcement');
      const status = String(data.status ?? 'queued');
      return {
        notificationId:
          typeof data.notificationId === 'string' ? data.notificationId : docSnap.id,
        title: typeof data.title === 'string' ? data.title : 'Untitled notification',
        body: typeof data.body === 'string' ? data.body : '',
        source: [
          'admin_announcement',
          'community_post',
          'community_announcement',
          'community_comment',
          'community_like',
        ].includes(source)
          ? source
          : 'admin_announcement',
        audience:
          data.audience === 'active_users' || data.audience === 'specific_user'
            ? data.audience
            : 'all_users',
        status: ['queued', 'sent', 'partial', 'failed'].includes(status) ? status : 'queued',
        targetCount: typeof data.targetCount === 'number' ? data.targetCount : undefined,
        successCount: typeof data.successCount === 'number' ? data.successCount : undefined,
        failureCount: typeof data.failureCount === 'number' ? data.failureCount : undefined,
        deliveryNote: typeof data.deliveryNote === 'string' ? data.deliveryNote : undefined,
        createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
        createdAt: toIso(data.createdAt),
      };
    })
    .sort((a, b) => {
      const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
      const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
      return bTime - aTime;
    });

  return { notifications, totalCount };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
