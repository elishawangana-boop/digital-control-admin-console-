import {
  createAdminHandler,
  optionalString,
  requireActiveAdmin,
  requireOwner,
  requireStrictBoolean,
  writeAuditLog,
} from '../../cloudflare-lib/adminCore';
import { SERVER_TIMESTAMP } from '../../cloudflare-lib/firestoreRest';
import { ApiError, VERSION_PATTERN } from '../../cloudflare-lib/types';

/** 8. Owner-only remote configuration update with strict type and version validation. */
const endpoint = createAdminHandler(async (ctx) => {
  const { admin: actor } = await requireActiveAdmin(ctx, 'configuration.manage');
  requireOwner(actor);

  const maintenanceMode = requireStrictBoolean(ctx.payload.maintenanceMode, 'maintenanceMode');
  const maintenanceMessage =
    optionalString(ctx.payload.maintenanceMessage, 'maintenanceMessage', 500) ?? '';
  const minimumAndroidVersion =
    optionalString(ctx.payload.minimumAndroidVersion, 'minimumAndroidVersion', 32) ?? '';
  const latestAndroidVersion =
    optionalString(ctx.payload.latestAndroidVersion, 'latestAndroidVersion', 32) ?? '';
  const communityEnabled = requireStrictBoolean(ctx.payload.communityEnabled, 'communityEnabled');
  const supportSubmissionEnabled = requireStrictBoolean(
    ctx.payload.supportSubmissionEnabled,
    'supportSubmissionEnabled'
  );
  const announcementsEnabled = requireStrictBoolean(
    ctx.payload.announcementsEnabled,
    'announcementsEnabled'
  );

  if (!VERSION_PATTERN.test(minimumAndroidVersion)) {
    throw new ApiError(
      'invalid-argument',
      'minimumAndroidVersion contains invalid characters (use letters, numbers, dots, underscores, or hyphens).'
    );
  }
  if (!VERSION_PATTERN.test(latestAndroidVersion)) {
    throw new ApiError(
      'invalid-argument',
      'latestAndroidVersion contains invalid characters (use letters, numbers, dots, underscores, or hyphens).'
    );
  }

  const diffMeta = await ctx.db.runTransaction(async (tx) => {
    const existing = await tx.get('appConfiguration', 'global');
    const prev = existing.exists && existing.data ? existing.data : null;

    const next = {
      key: 'global',
      maintenanceMode,
      maintenanceMessage,
      minimumAndroidVersion,
      latestAndroidVersion,
      communityEnabled,
      supportSubmissionEnabled,
      announcementsEnabled,
      updatedAt: SERVER_TIMESTAMP,
      updatedBy: actor.uid,
    };

    if (existing.exists) {
      tx.update('appConfiguration', 'global', next);
    } else {
      tx.create('appConfiguration', 'global', next);
    }

    return {
      previous: prev
        ? {
            maintenanceMode: prev.maintenanceMode ?? null,
            communityEnabled: prev.communityEnabled ?? null,
            supportSubmissionEnabled: prev.supportSubmissionEnabled ?? null,
            announcementsEnabled: prev.announcementsEnabled ?? null,
            minimumAndroidVersion: prev.minimumAndroidVersion ?? '',
            latestAndroidVersion: prev.latestAndroidVersion ?? '',
          }
        : null,
      next: {
        maintenanceMode,
        communityEnabled,
        supportSubmissionEnabled,
        announcementsEnabled,
        minimumAndroidVersion,
        latestAndroidVersion,
      },
    };
  });

  await writeAuditLog(ctx.db, {
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'configuration.updated',
    targetResource: 'appConfiguration/global',
    result: 'success',
    metadata: diffMeta,
  });

  return { updated: true };
});

export const onRequestOptions = endpoint.onRequestOptions;
export const onRequestPost = endpoint.onRequestPost;
