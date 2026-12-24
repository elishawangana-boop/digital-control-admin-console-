import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  type DocumentData,
} from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import type {
  AdminInvite,
  AdminProfile,
  AppConfiguration,
  AuditLogEntry,
  CommunityReportSummary,
  ManagedUser,
  NotificationRecord,
  PermissionKey,
  SupportCase,
  SupportPriority,
  SupportStatus,
} from '@/src/types/admin';

class BackendCallError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'BackendCallError';
    this.code = code;
  }
}

const ADMIN_API_BASE_URL = (import.meta.env.VITE_ADMIN_API_BASE_URL || '/api').replace(/\/+$/, '');

async function callAdminEndpoint<TResponse = Record<string, unknown>>(
  endpointName: string,
  payload: Record<string, unknown> = {}
): Promise<TResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new BackendCallError('functions/unauthenticated', 'Please sign in first.');
  }

  const idToken = await currentUser.getIdToken();
  const res = await fetch(`${ADMIN_API_BASE_URL}/${endpointName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    if (res.status === 404 || res.ok) {
      throw new BackendCallError(
        'functions/not-found',
        `Admin API endpoint "/api/${endpointName}" is not deployed in this environment.`
      );
    }
    throw new BackendCallError(
      'functions/internal',
      `Admin API returned an unexpected response (HTTP ${res.status}).`
    );
  }

  const body = (await res.json()) as {
    data?: TResponse;
    error?: { code?: string; message?: string };
  };

  if (!res.ok) {
    const rawCode = typeof body.error?.code === 'string' ? body.error.code : '';
    const mappedCode = rawCode
      ? rawCode.startsWith('functions/')
        ? rawCode
        : `functions/${rawCode}`
      : res.status === 401
        ? 'functions/unauthenticated'
        : res.status === 403
          ? 'functions/permission-denied'
          : res.status === 404
            ? 'functions/not-found'
            : res.status === 409
              ? 'functions/already-exists'
              : res.status === 412
                ? 'functions/failed-precondition'
                : 'functions/internal';
    throw new BackendCallError(
      mappedCode,
      body.error?.message || `Admin API request failed (HTTP ${res.status}).`
    );
  }

  return (body.data ?? ({} as TResponse)) as TResponse;
}

export type DataAvailability =
  | 'live'
  | 'empty'
  | 'permission_denied'
  | 'not_configured'
  | 'backend_missing'
  | 'error';

export interface QueryOutcome<T> {
  data: T;
  availability: DataAvailability;
  message: string;
  source: string;
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return new Date(value).toISOString();
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const secs = Number((value as { seconds: unknown }).seconds);
    if (Number.isFinite(secs)) return new Date(secs * 1000).toISOString();
  }
  return null;
}

function extractErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code);
  }
  return '';
}

function classifyError(error: unknown): { availability: DataAvailability; message: string } {
  const code = extractErrorCode(error);
  const raw = error instanceof Error ? error.message : String(error);

  if (code.includes('permission-denied') || raw.toLowerCase().includes('insufficient permissions')) {
    return {
      availability: 'permission_denied',
      message: 'Access denied by Firestore security rules. Ensure your administrator record and backend rules are configured.',
    };
  }
  if (code.includes('not-found') || code.includes('unimplemented')) {
    return {
      availability: 'backend_missing',
      message: 'Required backend endpoint or collection is not yet deployed.',
    };
  }
  if (raw.toLowerCase().includes('quota exceeded')) {
    return {
      availability: 'error',
      message: 'Firestore daily quota exceeded. Usage resets at midnight Pacific.',
    };
  }
  return {
    availability: 'error',
    message: raw || 'Unable to retrieve data from Firebase.',
  };
}

function normalizePermissions(raw: unknown): PermissionKey[] {
  const allowed: PermissionKey[] = [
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
  ];
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is PermissionKey => typeof item === 'string' && allowed.includes(item as PermissionKey));
}

function mapAdminDoc(
  id: string,
  data: DocumentData,
  source: AdminProfile['verificationSource']
): AdminProfile | null {
  if (data.role !== 'owner' && data.role !== 'support') {
    return null;
  }
  if (typeof data.uid === 'string' && data.uid !== id) {
    return null;
  }
  return {
    uid: id,
    email: typeof data.email === 'string' ? data.email : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : 'Administrator',
    role: data.role,
    active: data.active === true,
    permissions: normalizePermissions(data.permissions),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : null,
    lastLoginAt: toIso(data.lastLoginAt),
    verificationSource: source,
  };
}

/**
 * Verifies administrator identity through the trusted Cloud Function first,
 * falling back to a read-only self-get of `/admins/{uid}` strictly when the
 * callable function has not yet been deployed (`not-found` / `unimplemented`).
 * Never trusts browser-supplied roles and never masks backend errors.
 */
export async function fetchVerifiedAdminProfile(uid: string): Promise<{
  profile: AdminProfile | null;
  reason: 'found' | 'not_registered' | 'permission_denied' | 'error';
  message: string;
}> {
  // 1. Attempt server-verified backend API (`/api/getAdminProfile`)
  try {
    const data = await callAdminEndpoint<Partial<AdminProfile>>('getAdminProfile', {});
    const mapped = data ? mapAdminDoc(uid, data, 'callable_function') : null;
    if (mapped) {
      return {
        profile: mapped,
        reason: 'found',
        message: 'Verified by Admin Console backend API.',
      };
    }
    return {
      profile: null,
      reason: 'not_registered',
      message: 'Backend returned an invalid administrator profile.',
    };
  } catch (callableError) {
    const code = extractErrorCode(callableError);
    if (code === 'functions/permission-denied' || code === 'functions/unauthenticated') {
      const serverMessage =
        callableError instanceof Error && callableError.message.trim()
          ? callableError.message.trim()
          : 'This Google account is not registered as an active administrator.';
      return {
        profile: null,
        reason: 'not_registered',
        message: serverMessage,
      };
    }
    if (code !== 'functions/not-found' && code !== 'functions/unimplemented') {
      const classified = classifyError(callableError);
      const hint =
        code === 'functions/internal'
          ? ' Ensure Cloudflare backend secrets are configured in Cloudflare Pages.'
          : '';
      return {
        profile: null,
        reason: 'error',
        message: `${classified.message}${hint}`,
      };
    }
  }

  // 2. Fallback read-only check strictly when getAdminProfile is not yet deployed
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (!snap.exists()) {
      return {
        profile: null,
        reason: 'not_registered',
        message: `No administrator record found at /${path}.`,
      };
    }
    const mapped = mapAdminDoc(snap.id, snap.data(), 'firestore_registry');
    if (!mapped || mapped.uid !== uid) {
      return {
        profile: null,
        reason: 'not_registered',
        message: `Administrator record at /${path} has an invalid role or mismatched UID.`,
      };
    }
    return {
      profile: mapped,
      reason: 'found',
      message: 'Verified against Firestore /admins registry.',
    };
  } catch (error) {
    const classified = classifyError(error);
    if (classified.availability === 'permission_denied') {
      return {
        profile: null,
        reason: 'permission_denied',
        message:
          'Unable to verify administrator status yet. Deploy the getAdminProfile Cloud Function or merge the proposed /admins read rule.',
      };
    }
    return {
      profile: null,
      reason: 'error',
      message: classified.message,
    };
  }
}

export async function safeCountCollection(collectionName: string): Promise<QueryOutcome<number | null>> {
  if (collectionName === 'users' || collectionName === 'communityReports') {
    const endpoint = collectionName === 'users' ? 'listUsers' : 'listCommunityReports';
    try {
      const res = await callAdminEndpoint<{ totalCount?: number }>(endpoint, {
        countOnly: true,
      });
      const count = typeof res.totalCount === 'number' && Number.isFinite(res.totalCount) ? res.totalCount : 0;
      return {
        data: count,
        availability: count > 0 ? 'live' : 'empty',
        message: count > 0 ? 'Live count retrieved via Owner-only backend API.' : `Collection "${collectionName}" currently has 0 documents.`,
        source: `API /${endpoint}`,
      };
    } catch (error) {
      const classified = classifyError(error);
      return {
        data: null,
        availability: classified.availability,
        message: classified.message,
        source: `API /${endpoint}`,
      };
    }
  }

  try {
    const snap = await getCountFromServer(collection(db, collectionName));
    const count = snap.data().count;
    return {
      data: count,
      availability: count > 0 ? 'live' : 'empty',
      message: count > 0 ? 'Live count retrieved from Firestore.' : `Collection "${collectionName}" currently has 0 documents.`,
      source: `Firestore /${collectionName}`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: null,
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${collectionName}`,
    };
  }
}

/**
 * Fetches users strictly via the Owner-only Cloudflare backend endpoint,
 * omitting sensitive fields (PINs, PIN hashes, auth secrets, private habit
 * payloads, or local device app lists) while keeping Firestore /users locked.
 */
export async function fetchUsersDirectory(maxRows = 50): Promise<QueryOutcome<ManagedUser[]>> {
  const path = 'users';
  const safeLimit = Math.max(1, Math.min(200, Math.floor(maxRows)));
  try {
    const res = await callAdminEndpoint<{ users?: ManagedUser[]; totalCount?: number }>('listUsers', {
      limit: safeLimit,
    });
    const rows = Array.isArray(res.users) ? res.users : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} user record(s).` : 'No user documents returned from /users.',
      source: `API /listUsers`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

export async function fetchCommunityReports(maxRows = 25): Promise<QueryOutcome<CommunityReportSummary[]>> {
  const path = 'communityReports';
  const safeLimit = Math.max(1, Math.min(200, Math.floor(maxRows)));
  try {
    const res = await callAdminEndpoint<{ reports?: CommunityReportSummary[]; totalCount?: number }>(
      'listCommunityReports',
      { limit: safeLimit }
    );
    const rows = Array.isArray(res.reports) ? res.reports : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} report(s).` : 'No community reports found.',
      source: `API /listCommunityReports`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

export async function fetchSupportCases(maxRows = 50): Promise<QueryOutcome<SupportCase[]>> {
  const path = 'supportCases';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    const rows: SupportCase[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        caseId: typeof data.caseId === 'string' ? data.caseId : d.id,
        userId: typeof data.userId === 'string' ? data.userId : '',
        userEmail: typeof data.userEmail === 'string' ? data.userEmail : undefined,
        subject: typeof data.subject === 'string' ? data.subject : 'Untitled case',
        description: typeof data.description === 'string' ? data.description : '',
        status: (['open', 'in_progress', 'waiting_user', 'resolved', 'closed'].includes(String(data.status))
          ? data.status
          : 'open') as SupportStatus,
        priority: (['low', 'normal', 'high', 'urgent'].includes(String(data.priority))
          ? data.priority
          : 'normal') as SupportPriority,
        assignedToUid: typeof data.assignedToUid === 'string' ? data.assignedToUid : undefined,
        assignedToName: typeof data.assignedToName === 'string' ? data.assignedToName : undefined,
        internalNotes: typeof data.internalNotes === 'string' ? data.internalNotes : undefined,
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} support case(s).` : 'No support cases recorded yet.',
      source: `Firestore /${path}`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

export async function updateSupportCaseRecord(
  caseId: string,
  payload: {
    status: SupportStatus;
    priority: SupportPriority;
    internalNotes?: string;
    assignedToUid?: string;
    assignedToName?: string;
  }
): Promise<void> {
  // Strictly route support case mutations through the audited backend API.
  // Never fall back to direct client Firestore writes (preserves audit logging and RBAC invariants).
  await callAdminEndpoint('updateSupportCase', { caseId, ...payload });
}

export async function fetchAdministrators(): Promise<QueryOutcome<AdminProfile[]>> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    const rows = snap.docs
      .map((d) => mapAdminDoc(d.id, d.data(), 'firestore_registry'))
      .filter((row): row is AdminProfile => row !== null);
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} administrator(s).` : 'No administrator documents returned.',
      source: `Firestore /${path}`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

export async function fetchAuditLogs(maxRows = 100): Promise<QueryOutcome<AuditLogEntry[]>> {
  const path = 'adminAuditLogs';
  try {
    const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    const rows: AuditLogEntry[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        eventId: typeof data.eventId === 'string' ? data.eventId : d.id,
        actorUid: typeof data.actorUid === 'string' ? data.actorUid : 'unknown',
        actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : undefined,
        actorRole: data.actorRole === 'owner' || data.actorRole === 'support' ? data.actorRole : 'system',
        action: typeof data.action === 'string' ? data.action : 'unknown_action',
        targetResource: typeof data.targetResource === 'string' ? data.targetResource : 'unknown',
        result: data.result === 'denied' || data.result === 'failure' ? data.result : 'success',
        metadata: typeof data.metadata === 'object' && data.metadata !== null ? (data.metadata as Record<string, unknown>) : undefined,
        timestamp: toIso(data.timestamp),
      };
    });
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} audit event(s).` : 'No audit log entries recorded yet.',
      source: `Firestore /${path}`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

export async function fetchNotificationHistory(maxRows = 50): Promise<QueryOutcome<NotificationRecord[]>> {
  const path = 'notificationHistory';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    const rows: NotificationRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        notificationId: typeof data.notificationId === 'string' ? data.notificationId : d.id,
        title: typeof data.title === 'string' ? data.title : 'Untitled notification',
        body: typeof data.body === 'string' ? data.body : '',
        source: (['admin_announcement', 'community_post', 'community_announcement', 'community_comment', 'community_like'].includes(
          String(data.source)
        )
          ? data.source
          : 'admin_announcement') as NotificationRecord['source'],
        audience:
          data.audience === 'active_users' || data.audience === 'specific_user' ? data.audience : 'all_users',
        status: (['queued', 'sent', 'partial', 'failed'].includes(String(data.status))
          ? data.status
          : 'queued') as NotificationRecord['status'],
        targetCount: typeof data.targetCount === 'number' ? data.targetCount : undefined,
        successCount: typeof data.successCount === 'number' ? data.successCount : undefined,
        failureCount: typeof data.failureCount === 'number' ? data.failureCount : undefined,
        deliveryNote: typeof data.deliveryNote === 'string' ? data.deliveryNote : undefined,
        createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
        createdAt: toIso(data.createdAt),
      };
    });
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} notification record(s).` : 'No notification dispatch logs found yet.',
      source: `Firestore /${path}`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

export async function fetchAppConfiguration(): Promise<QueryOutcome<AppConfiguration | null>> {
  const path = 'appConfiguration/global';
  try {
    const snap = await getDoc(doc(db, 'appConfiguration', 'global'));
    if (!snap.exists()) {
      return {
        data: null,
        availability: 'empty',
        message: 'No global server-controlled configuration document exists yet.',
        source: `Firestore /${path}`,
      };
    }
    const d = snap.data();
    return {
      data: {
        key: typeof d.key === 'string' ? d.key : snap.id,
        maintenanceMode: d.maintenanceMode === true,
        maintenanceMessage: typeof d.maintenanceMessage === 'string' ? d.maintenanceMessage : '',
        minimumAndroidVersion: typeof d.minimumAndroidVersion === 'string' ? d.minimumAndroidVersion : '',
        latestAndroidVersion: typeof d.latestAndroidVersion === 'string' ? d.latestAndroidVersion : '',
        communityEnabled: d.communityEnabled !== false,
        supportSubmissionEnabled: d.supportSubmissionEnabled === true,
        announcementsEnabled: d.announcementsEnabled !== false,
        updatedAt: toIso(d.updatedAt),
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : null,
      },
      availability: 'live',
      message: 'Loaded live configuration from Firestore.',
      source: `Firestore /${path}`,
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: null,
      availability: classified.availability,
      message: classified.message,
      source: `Firestore /${path}`,
    };
  }
}

/**
 * Trusted backend API wrappers — these execute strictly server-side
 * on Cloudflare Pages Functions (`/api/*`) with Firebase ID token verification.
 */
export async function invokeCreateSupportAdmin(input: {
  email: string;
  displayName: string;
  permissions: PermissionKey[];
}): Promise<{ status?: 'active' | 'invited'; inviteId?: string; uid?: string }> {
  return callAdminEndpoint('createSupportAdministrator', input);
}

export async function fetchAdminInvites(): Promise<QueryOutcome<AdminInvite[]>> {
  try {
    const res = await callAdminEndpoint<{ invites?: AdminInvite[] }>('listAdminInvites', {});
    const rows = Array.isArray(res.invites) ? res.invites : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} pending invite(s).` : 'No pending invites.',
      source: 'API /listAdminInvites',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: 'API /listAdminInvites',
    };
  }
}

export async function invokeRevokeAdminInvite(input: { inviteId: string }): Promise<void> {
  await callAdminEndpoint('revokeAdminInvite', input);
}

export async function invokeUpdateAdminPermissions(input: {
  targetUid: string;
  permissions: PermissionKey[];
}): Promise<void> {
  await callAdminEndpoint('updateAdministratorPermissions', input);
}

export async function invokeDeactivateAdmin(input: {
  targetUid: string;
  active: boolean;
}): Promise<void> {
  await callAdminEndpoint('deactivateAdministrator', input);
}

export async function invokeRevokeAdmin(input: { targetUid: string }): Promise<void> {
  await callAdminEndpoint('revokeAdministratorAccess', input);
}

export async function invokeSendAdminNotification(input: {
  title: string;
  body: string;
  audience: 'all_users' | 'active_users' | 'specific_user';
  targetUserId?: string;
}): Promise<{
  notificationId?: string;
  status?: NotificationRecord['status'];
  targetCount?: number;
  successCount?: number;
  failureCount?: number;
  deliveryNote?: string;
}> {
  return callAdminEndpoint('sendAdminNotification', input);
}

export async function invokeModerateCommunityReport(input: {
  reportId: string;
  action: 'resolve_report' | 'dismiss_report' | 'delete_post' | 'delete_comment';
  postId?: string;
  commentId?: string;
  resolutionNote?: string;
}): Promise<{
  reportId?: string;
  status?: string;
  action?: string;
  contentDeleted?: boolean;
  alreadyMissing?: boolean;
}> {
  return callAdminEndpoint('moderateCommunityReport', input);
}

export async function invokeCreateSupportCase(input: {
  userId: string;
  userEmail?: string;
  subject: string;
  description: string;
  priority: SupportPriority;
}): Promise<{ caseId?: string }> {
  return callAdminEndpoint<{ caseId?: string }>('createSupportCase', input);
}

export async function invokeUpdateRemoteConfiguration(
  input: Omit<AppConfiguration, 'key' | 'updatedAt' | 'updatedBy'>
): Promise<void> {
  await callAdminEndpoint('updateRemoteConfiguration', { key: 'global', ...input });
}
