import {
  createAdminHandler,
  requireActiveAdmin,
} from '../../cloudflare-lib/adminCore';

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

/** Active-admin read endpoint for /appConfiguration/global. */
const endpoint = createAdminHandler(async (ctx) => {
  await requireActiveAdmin(ctx);

  const snap = await ctx.db.get('appConfiguration', 'global');
  if (!snap.exists || !snap.data) {
    return { configuration: null };
  }

  const d = snap.data;
  return {
    configuration: {
      key: typeof d.key === 'string' ? d.key : snap.id,
      maintenanceMode: d.maintenanceMode === true,
      maintenanceMessage: typeof d.maintenanceMessage === 'string' ? d.maintenanceMessage : '',
      minimumAndroidVersion:
        typeof d.minimumAndroidVersion === 'string' ? d.minimumAndroidVersion : '',
      latestAndroidVersion:
        typeof d.latestAndroidVersion === 'string' ? d.latestAndroidVersion : '',
      communityEnabled: d.communityEnabled !== false,
      supportSubmissionEnabled: d.supportSubmissionEnabled === true,
      announcementsEnabled: d.announcementsEnabled !== false,
      updatedAt: toIso(d.updatedAt),
      updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : null,
    },
  };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
