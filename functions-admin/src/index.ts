import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { createHash, randomUUID } from 'node:crypto';

/**
 * Digital Control Admin Console — Additive Cloud Functions v2 Handlers
 *
 * PRESERVATION RULE:
 * Do NOT overwrite your existing `functions/index.js`.
 * Keep all four existing community notification triggers unchanged:
 *   - onCommunityPostCreated
 *   - onCommunityAnnouncementCreated
 *   - onCommunityCommentCreated
 *   - onCommunityLikeCreated
 *
 * Mount these exports additively inside your existing functions codebase only
 * after security review and explicit owner approval.
 */

const REGION = 'europe-west2';
const DATABASE_ID = 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98';

if (!getApps().length) {
  initializeApp();
}

const db = getFirestore(DATABASE_ID);
const auth = getAuth();

type AdminRole = 'owner' | 'support';
type PermissionKey =
  | 'dashboard.view'
  | 'users.view'
  | 'analytics.view'
  | 'diagnostics.view'
  | 'support.manage'
  | 'subscriptions.view'
  | 'configuration.manage'
  | 'notifications.manage'
  | 'administrators.manage'
  | 'audit.view';

const ALL_PERMISSION_KEYS = new Set<PermissionKey>([
  'dashboard.view',
  'users.view',
  'analytics.view',
  'diagnostics.view',
  'support.manage',
  'subscriptions.view',
  'configuration.manage',
  'notifications.manage',
  'administrators.manage',
  'audit.view',
]);

const SUPPORT_ALLOWED_PERMISSIONS = new Set<PermissionKey>([
  'dashboard.view',
  'diagnostics.view',
  'support.manage',
]);

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VERSION_PATTERN = /^[a-zA-Z0-9._-]{0,32}$/;
const VALID_STATUSES = new Set(['open', 'in_progress', 'waiting_user', 'resolved', 'closed']);
const VALID_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
const VALID_AUDIENCES = new Set(['all_users', 'active_users', 'specific_user']);

const LOGIN_AUDIT_THROTTLE_MS = 15 * 60 * 1000;
const DENIED_AUDIT_THROTTLE_MS = 5 * 60 * 1000;
const recentDeniedLogs = new Map<string, number>();

interface VerifiedAdmin {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
  permissions: PermissionKey[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requirePayloadObject(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) {
    throw new HttpsError('invalid-argument', 'Request payload must be a JSON object.');
  }
  return raw;
}

function requireString(value: unknown, fieldName: string, minLen: number, maxLen: number): string {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must be between ${minLen} and ${maxLen} characters.`
    );
  }
  return trimmed;
}

function optionalString(value: unknown, fieldName: string, maxLen: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new HttpsError('invalid-argument', `${fieldName} cannot exceed ${maxLen} characters.`);
  }
  return trimmed;
}

function requireStrictBoolean(value: unknown, fieldName: string): boolean {
  if (typeof value !== 'boolean') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a boolean.`);
  }
  return value;
}

function requireValidId(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (!ID_PATTERN.test(trimmed)) {
    throw new HttpsError('invalid-argument', `Invalid ${fieldName}.`);
  }
  return trimmed;
}

function requireSupportPermissions(raw: unknown): PermissionKey[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpsError('invalid-argument', 'Assign at least one valid Support permission.');
  }
  const deduped = new Set<PermissionKey>();
  for (const item of raw) {
    if (typeof item !== 'string' || !SUPPORT_ALLOWED_PERMISSIONS.has(item as PermissionKey)) {
      throw new HttpsError(
        'invalid-argument',
        `Permission "${String(item)}" is not assignable to Support Administrators.`
      );
    }
    deduped.add(item as PermissionKey);
  }
  return Array.from(deduped);
}

function isAlreadyExistsError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const err = error as { code?: unknown; message?: unknown };
  return (
    err.code === 6 ||
    err.code === 'already-exists' ||
    err.code === 'ALREADY_EXISTS' ||
    (typeof err.message === 'string' && err.message.toLowerCase().includes('already exists'))
  );
}

function shouldWriteDeniedAudit(uid: string, action: string): boolean {
  const key = `${uid}:${action}`;
  const now = Date.now();
  const prev = recentDeniedLogs.get(key) ?? 0;
  if (now - prev < DENIED_AUDIT_THROTTLE_MS) {
    return false;
  }
  // Keep in-memory cache bounded per instance.
  if (recentDeniedLogs.size > 500) {
    recentDeniedLogs.clear();
  }
  recentDeniedLogs.set(key, now);
  return true;
}

async function ensureUserExists(userId: string): Promise<void> {
  const authUser = await auth.getUser(userId).catch(() => null);
  if (authUser) return;
  const userSnap = await db.collection('users').doc(userId).get();
  if (!userSnap.exists) {
    throw new HttpsError('not-found', `User "${userId}" was not found in Firebase Auth or /users.`);
  }
}

async function writeAuditLog(params: {
  actorUid: string;
  actorEmail?: string;
  actorRole: AdminRole | 'system';
  action: string;
  targetResource: string;
  result: 'success' | 'denied' | 'failure';
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const eventId = randomUUID();
  await db.collection('adminAuditLogs').doc(eventId).create({
    eventId,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail ?? null,
    actorRole: params.actorRole,
    action: params.action,
    targetResource: params.targetResource,
    result: params.result,
    metadata: params.metadata ?? {},
    timestamp: FieldValue.serverTimestamp(),
  });
}

async function requireActiveAdmin(
  request: CallableRequest<unknown>,
  requiredPermission?: PermissionKey
): Promise<{ admin: VerifiedAdmin; lastLoginMs: number | null }> {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  if (request.auth.token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'A verified email address is required.');
  }

  const uid = request.auth.uid;
  const snap = await db.collection('admins').doc(uid).get();
  if (!snap.exists) {
    throw new HttpsError('permission-denied', 'No administrator record found for this account.');
  }

  const data = snap.data() ?? {};
  if (data.uid !== undefined && data.uid !== uid) {
    throw new HttpsError('permission-denied', 'Administrator record UID does not match authenticated user.');
  }
  if (
    typeof request.auth.token.email === 'string' &&
    typeof data.email === 'string' &&
    data.email.trim().toLowerCase() !== request.auth.token.email.trim().toLowerCase()
  ) {
    throw new HttpsError('permission-denied', 'Administrator record email does not match authenticated account.');
  }
  if (data.role !== 'owner' && data.role !== 'support') {
    throw new HttpsError('permission-denied', 'Administrator record has an invalid role.');
  }

  const role: AdminRole = data.role;
  const active = data.active === true;
  const rawPermissions: PermissionKey[] = Array.isArray(data.permissions)
    ? data.permissions.filter(
        (p): p is PermissionKey =>
          typeof p === 'string' &&
          ALL_PERMISSION_KEYS.has(p as PermissionKey) &&
          (role === 'owner' || SUPPORT_ALLOWED_PERMISSIONS.has(p as PermissionKey))
      )
    : [];

  if (!active) {
    if (shouldWriteDeniedAudit(uid, requiredPermission ?? 'admin.access')) {
      await writeAuditLog({
        actorUid: uid,
        actorEmail: request.auth.token.email,
        actorRole: role,
        action: requiredPermission ?? 'admin.access',
        targetResource: `admins/${uid}`,
        result: 'denied',
        metadata: { reason: 'inactive_account' },
      });
    }
    throw new HttpsError('permission-denied', 'Administrator account is deactivated.');
  }

  if (requiredPermission && role !== 'owner' && !rawPermissions.includes(requiredPermission)) {
    if (shouldWriteDeniedAudit(uid, requiredPermission)) {
      await writeAuditLog({
        actorUid: uid,
        actorEmail: request.auth.token.email,
        actorRole: role,
        action: requiredPermission,
        targetResource: `permission/${requiredPermission}`,
        result: 'denied',
        metadata: { reason: 'missing_permission' },
      });
    }
    throw new HttpsError('permission-denied', `Missing required permission: ${requiredPermission}`);
  }

  const lastLoginMs =
    data.lastLoginAt instanceof Timestamp ? data.lastLoginAt.toMillis() : null;

  return {
    admin: {
      uid,
      email: typeof data.email === 'string' ? data.email : String(request.auth.token.email ?? ''),
      displayName: typeof data.displayName === 'string' ? data.displayName : 'Administrator',
      role,
      active,
      permissions: rawPermissions,
    },
    lastLoginMs,
  };
}

function requireOwner(admin: VerifiedAdmin): void {
  if (admin.role !== 'owner') {
    throw new HttpsError('permission-denied', 'This operation requires Owner Administrator privileges.');
  }
}

/** 1. Verify current caller and return server-trusted admin profile. */
export const getAdminProfile = onCall({ region: REGION }, async (request) => {
  const { admin, lastLoginMs } = await requireActiveAdmin(request);

  const payload =
    request.data === undefined || request.data === null
      ? {}
      : requirePayloadObject(request.data);
  const forceRecord =
    payload.recordLogin === undefined
      ? false
      : requireStrictBoolean(payload.recordLogin, 'recordLogin');

  const isStale = lastLoginMs === null || Date.now() - lastLoginMs > LOGIN_AUDIT_THROTTLE_MS;
  if (forceRecord || isStale) {
    await db.collection('admins').doc(admin.uid).update({
      lastLoginAt: FieldValue.serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: admin.uid,
      actorEmail: admin.email,
      actorRole: admin.role,
      action: 'admin.login_verified',
      targetResource: `admins/${admin.uid}`,
      result: 'success',
    });
  }

  return admin;
});

/** 2. Create a least-privilege Support Administrator (NEVER grants admin: true, never overwrites). */
export const createSupportAdministrator = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'administrators.manage');
  requireOwner(actor);

  const payload = requirePayloadObject(request.data);
  const email = requireString(payload.email, 'email', 3, 254).toLowerCase();
  const displayName = requireString(payload.displayName, 'displayName', 1, 100);
  const permissions = requireSupportPermissions(payload.permissions);

  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpsError('invalid-argument', 'Valid email address required.');
  }

  // Target must already exist in Firebase Auth, be enabled, and have a verified email.
  const targetUser = await auth.getUserByEmail(email).catch(() => null);
  if (!targetUser) {
    throw new HttpsError(
      'not-found',
      'No Firebase Auth account exists for that email yet. Ask the user to sign in once with Google first.'
    );
  }
  if (targetUser.disabled) {
    throw new HttpsError('failed-precondition', 'Target Firebase Auth account is disabled.');
  }
  if (!targetUser.emailVerified) {
    throw new HttpsError(
      'failed-precondition',
      'Target user must have a verified email address before receiving Support access.'
    );
  }

  const targetRef = db.collection('admins').doc(targetUser.uid);

  await db.runTransaction(async (tx) => {
    const existing = await tx.get(targetRef);
    if (existing.exists) {
      const existingRole = String(existing.data()?.role ?? 'unknown');
      throw new HttpsError(
        'already-exists',
        `An administrator record already exists for this account (role: ${existingRole}). Refusing overwrite.`
      );
    }

    tx.create(targetRef, {
      uid: targetUser.uid,
      email,
      displayName,
      role: 'support',
      active: true,
      permissions,
      createdBy: actor.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.support_created',
    targetResource: `admins/${targetUser.uid}`,
    result: 'success',
    metadata: { email, permissions },
  });

  return { uid: targetUser.uid, role: 'support', permissions };
});

/** 3. Update permissions for an existing Support Administrator. */
export const updateAdministratorPermissions = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'administrators.manage');
  requireOwner(actor);

  const payload = requirePayloadObject(request.data);
  const targetUid = requireValidId(payload.targetUid, 'targetUid');
  const permissions = requireSupportPermissions(payload.permissions);

  if (targetUid === actor.uid) {
    throw new HttpsError('failed-precondition', 'Owner cannot modify their own permissions.');
  }

  const ref = db.collection('admins').doc(targetUid);
  const previousPermissions = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Administrator record not found.');
    }
    const data = snap.data() ?? {};
    if (data.role === 'owner') {
      throw new HttpsError('failed-precondition', 'Cannot modify singleton Owner permissions.');
    }
    if (data.role !== 'support') {
      throw new HttpsError('failed-precondition', 'Administrator record has an unsupported role.');
    }
    const prev = Array.isArray(data.permissions)
      ? data.permissions.filter((p): p is string => typeof p === 'string')
      : [];

    tx.update(ref, {
      permissions,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return prev;
  });

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.permissions_updated',
    targetResource: `admins/${targetUid}`,
    result: 'success',
    metadata: { previousPermissions, permissions },
  });

  return { uid: targetUid, permissions };
});

/** 4. Deactivate or reactivate a Support Administrator. */
export const deactivateAdministrator = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'administrators.manage');
  requireOwner(actor);

  const payload = requirePayloadObject(request.data);
  const targetUid = requireValidId(payload.targetUid, 'targetUid');
  const active = requireStrictBoolean(payload.active, 'active');

  if (targetUid === actor.uid) {
    throw new HttpsError('failed-precondition', 'Owner cannot deactivate their own account.');
  }

  const ref = db.collection('admins').doc(targetUid);
  const previousActive = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Administrator record not found.');
    }
    const data = snap.data() ?? {};
    if (data.role === 'owner') {
      throw new HttpsError('failed-precondition', 'Cannot deactivate singleton Owner.');
    }
    if (data.role !== 'support') {
      throw new HttpsError('failed-precondition', 'Administrator record has an unsupported role.');
    }
    const prev = data.active === true;

    tx.update(ref, {
      active,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return prev;
  });

  if (!active) {
    await auth.revokeRefreshTokens(targetUid);
  }

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: active ? 'admin.reactivated' : 'admin.deactivated',
    targetResource: `admins/${targetUid}`,
    result: 'success',
    metadata: { previousActive, active },
  });

  return { uid: targetUid, active };
});

/** 5. Permanently revoke a Support Administrator. */
export const revokeAdministratorAccess = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'administrators.manage');
  requireOwner(actor);

  const payload = requirePayloadObject(request.data);
  const targetUid = requireValidId(payload.targetUid, 'targetUid');

  if (targetUid === actor.uid) {
    throw new HttpsError('failed-precondition', 'Owner cannot revoke their own account.');
  }

  const ref = db.collection('admins').doc(targetUid);
  const snapshotMeta = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Administrator record not found.');
    }
    const data = snap.data() ?? {};
    if (data.role === 'owner') {
      throw new HttpsError('failed-precondition', 'Cannot revoke singleton Owner.');
    }
    if (data.role !== 'support') {
      throw new HttpsError('failed-precondition', 'Administrator record has an unsupported role.');
    }

    tx.delete(ref);
    return {
      revokedEmail: typeof data.email === 'string' ? data.email : null,
      revokedRole: data.role,
      revokedDisplayName: typeof data.displayName === 'string' ? data.displayName : null,
    };
  });

  await auth.revokeRefreshTokens(targetUid);

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'admin.revoked',
    targetResource: `admins/${targetUid}`,
    result: 'success',
    metadata: snapshotMeta,
  });

  return { uid: targetUid, revoked: true };
});

/**
 * 6. Create a validated support case (authorized admins holding `support.manage`).
 * End-user Android submission requires a separate user-facing callable once integrated.
 */
export const createSupportCase = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'support.manage');
  const payload = requirePayloadObject(request.data);

  const userId = requireValidId(payload.userId, 'userId');
  const userEmail = optionalString(payload.userEmail, 'userEmail', 254);
  const subject = requireString(payload.subject, 'subject', 3, 160);
  const description = requireString(payload.description, 'description', 1, 4000);
  const priority =
    payload.priority === undefined
      ? 'normal'
      : requireString(payload.priority, 'priority', 1, 16);

  if (userEmail && userEmail.length > 0 && !EMAIL_PATTERN.test(userEmail)) {
    throw new HttpsError('invalid-argument', 'Invalid contact email.');
  }
  if (!VALID_PRIORITIES.has(priority)) {
    throw new HttpsError('invalid-argument', 'Invalid priority.');
  }

  await ensureUserExists(userId);

  const caseId = `case_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  await db.collection('supportCases').doc(caseId).create({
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
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await writeAuditLog({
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

/** 7. Update support case workflow fields with closed-case lock for Support Admins. */
export const updateSupportCase = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'support.manage');
  const payload = requirePayloadObject(request.data);

  const caseId = requireValidId(payload.caseId, 'caseId');
  const status = requireString(payload.status, 'status', 1, 32);
  const priority = requireString(payload.priority, 'priority', 1, 16);
  const internalNotes = optionalString(payload.internalNotes, 'internalNotes', 4000);
  const assignedToUid =
    payload.assignedToUid === undefined
      ? undefined
      : requireValidId(payload.assignedToUid, 'assignedToUid');
  const assignedToName = optionalString(payload.assignedToName, 'assignedToName', 100);

  if (!VALID_STATUSES.has(status) || !VALID_PRIORITIES.has(priority)) {
    throw new HttpsError('invalid-argument', 'Invalid status or priority.');
  }

  const ref = db.collection('supportCases').doc(caseId);
  const auditMeta = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Support case not found.');
    }

    const existing = snap.data() ?? {};
    const previousStatus = String(existing.status ?? 'open');
    const previousPriority = String(existing.priority ?? 'normal');

    // Terminal-state lock: only Owner Administrator can modify or reopen a closed case.
    if (previousStatus === 'closed' && actor.role !== 'owner') {
      throw new HttpsError(
        'failed-precondition',
        'Closed support cases can only be reopened or modified by the Owner Administrator.'
      );
    }

    // Preserve existing assignment unless caller explicitly updates it.
    let nextAssignedUid =
      typeof existing.assignedToUid === 'string' ? existing.assignedToUid : undefined;
    let nextAssignedName =
      typeof existing.assignedToName === 'string' ? existing.assignedToName : undefined;

    if (assignedToUid !== undefined) {
      if (actor.role !== 'owner' && assignedToUid !== actor.uid) {
        throw new HttpsError(
          'permission-denied',
          'Support Administrators can only assign cases to themselves.'
        );
      }
      nextAssignedUid = assignedToUid;
      nextAssignedName =
        assignedToName && assignedToName.length > 0
          ? assignedToName
          : assignedToUid === actor.uid
            ? actor.displayName
            : nextAssignedName;
    }

    const updatePayload: Record<string, unknown> = {
      status,
      priority,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (internalNotes !== undefined) {
      updatePayload.internalNotes = internalNotes;
    }
    if (nextAssignedUid !== undefined) {
      updatePayload.assignedToUid = nextAssignedUid;
    }
    if (nextAssignedName !== undefined) {
      updatePayload.assignedToName = nextAssignedName;
    }

    tx.update(ref, updatePayload);

    return {
      previousStatus,
      status,
      previousPriority,
      priority,
      notesUpdated: internalNotes !== undefined,
      assignedToUid: nextAssignedUid ?? null,
    };
  });

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'support.case_updated',
    targetResource: `supportCases/${caseId}`,
    result: 'success',
    metadata: auditMeta,
  });

  return { caseId, status, priority };
});

/** 8. Owner-only remote configuration update with strict type and version validation. */
export const updateRemoteConfiguration = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'configuration.manage');
  requireOwner(actor);

  const payload = requirePayloadObject(request.data);
  const maintenanceMode = requireStrictBoolean(payload.maintenanceMode, 'maintenanceMode');
  const maintenanceMessage = optionalString(payload.maintenanceMessage, 'maintenanceMessage', 500) ?? '';
  const minimumAndroidVersion =
    optionalString(payload.minimumAndroidVersion, 'minimumAndroidVersion', 32) ?? '';
  const latestAndroidVersion =
    optionalString(payload.latestAndroidVersion, 'latestAndroidVersion', 32) ?? '';
  const communityEnabled = requireStrictBoolean(payload.communityEnabled, 'communityEnabled');
  const supportSubmissionEnabled = requireStrictBoolean(
    payload.supportSubmissionEnabled,
    'supportSubmissionEnabled'
  );
  const announcementsEnabled = requireStrictBoolean(
    payload.announcementsEnabled,
    'announcementsEnabled'
  );

  if (!VERSION_PATTERN.test(minimumAndroidVersion)) {
    throw new HttpsError(
      'invalid-argument',
      'minimumAndroidVersion contains invalid characters (use letters, numbers, dots, underscores, or hyphens).'
    );
  }
  if (!VERSION_PATTERN.test(latestAndroidVersion)) {
    throw new HttpsError(
      'invalid-argument',
      'latestAndroidVersion contains invalid characters (use letters, numbers, dots, underscores, or hyphens).'
    );
  }

  const ref = db.collection('appConfiguration').doc('global');
  const diffMeta = await db.runTransaction(async (tx) => {
    const existing = await tx.get(ref);
    const prev = existing.exists ? existing.data() ?? {} : null;

    const next = {
      key: 'global',
      maintenanceMode,
      maintenanceMessage,
      minimumAndroidVersion,
      latestAndroidVersion,
      communityEnabled,
      supportSubmissionEnabled,
      announcementsEnabled,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: actor.uid,
    };

    if (existing.exists) {
      tx.update(ref, next);
    } else {
      tx.create(ref, next);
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

  await writeAuditLog({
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

/**
 * 9. Owner-only notification dispatch queue with atomic duplicate suppression.
 * Queues documents as `status: 'queued'` for the existing notification worker —
 * never replaces the four preserved community notification triggers.
 */
export const sendAdminNotification = onCall({ region: REGION }, async (request) => {
  const { admin: actor } = await requireActiveAdmin(request, 'notifications.manage');
  requireOwner(actor);

  const payload = requirePayloadObject(request.data);
  const title = requireString(payload.title, 'title', 1, 120);
  const body = requireString(payload.body, 'body', 1, 1000);
  const audience = requireString(payload.audience, 'audience', 1, 32);

  if (!VALID_AUDIENCES.has(audience)) {
    throw new HttpsError('invalid-argument', 'Invalid audience.');
  }

  let targetUserId: string | undefined;
  if (audience === 'specific_user') {
    targetUserId = requireValidId(payload.targetUserId, 'targetUserId');
    await ensureUserExists(targetUserId);
  } else if (payload.targetUserId !== undefined && payload.targetUserId !== '') {
    throw new HttpsError(
      'invalid-argument',
      'targetUserId must only be supplied when audience is "specific_user".'
    );
  }

  // Atomic short-window dedup key (same title + body + audience within UTC hour bucket)
  const hourBucket = new Date().toISOString().slice(0, 13);
  const dedupHash = createHash('sha256')
    .update(`${title}|${body}|${audience}|${targetUserId ?? ''}|${hourBucket}`)
    .digest('hex')
    .slice(0, 20);
  const notificationId = `ntf_${dedupHash}`;

  const ref = db.collection('notificationHistory').doc(notificationId);
  try {
    await ref.create({
      notificationId,
      title,
      body,
      source: 'admin_announcement',
      audience,
      ...(targetUserId ? { targetUserId } : {}),
      status: 'queued',
      createdBy: actor.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    if (isAlreadyExistsError(error)) {
      throw new HttpsError(
        'already-exists',
        'An identical announcement was already queued in this hour window. Duplicate suppressed.'
      );
    }
    throw error;
  }

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'notification.queued',
    targetResource: `notificationHistory/${notificationId}`,
    result: 'success',
    metadata: { audience, ...(targetUserId ? { targetUserId } : {}) },
  });

  return { notificationId, status: 'queued' };
});
