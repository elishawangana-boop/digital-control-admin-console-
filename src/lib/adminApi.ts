import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  Timestamp,
  type DocumentData,
} from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import type {
  ActiveOverrideSummary,
  AdminInvite,
  AdminProfile,
  AppConfiguration,
  AssistantTone,
  AuditLogEntry,
  CommunityComment,
  CommunityPost,
  CommunityPostImagePayload,
  CommunityReportStatus,
  CommunityReportSummary,
  ManagedUser,
  ModerationHistoryEntry,
  NotificationRecord,
  PermissionKey,
  SupportAssistantConfig,
  SupportAttachmentPayload,
  SupportCase,
  SupportPriority,
  SupportReply,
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
  const endpointMap: Record<string, string> = {
    users: 'listUsers',
    communityReports: 'listCommunityReports',
    supportCases: 'listSupportCases',
    adminAuditLogs: 'listAuditLogs',
    notificationHistory: 'listNotificationHistory',
  };
  const endpoint = endpointMap[collectionName];
  if (endpoint) {
    try {
      const res = await callAdminEndpoint<{ totalCount?: number }>(endpoint, {
        countOnly: true,
      });
      const count = typeof res.totalCount === 'number' && Number.isFinite(res.totalCount) ? res.totalCount : 0;
      return {
        data: count,
        availability: count > 0 ? 'live' : 'empty',
        message: count > 0 ? 'Live count retrieved from Firebase via backend API.' : `Collection "${collectionName}" currently has 0 documents.`,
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

export async function fetchSupportCases(maxRows = 250): Promise<QueryOutcome<SupportCase[]>> {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(maxRows)));
  try {
    const res = await callAdminEndpoint<{ cases?: SupportCase[]; totalCount?: number }>('listSupportCases', {
      limit: safeLimit,
    });
    const rows = Array.isArray(res.cases) ? res.cases : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} support case(s).` : 'No support cases recorded yet.',
      source: 'API /listSupportCases (/supportCases + /supportReports)',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: 'API /listSupportCases',
    };
  }
}

export async function invokeMarkSupportCaseRead(input: {
  caseId: string;
  read: boolean;
}): Promise<{
  caseId?: string;
  read?: boolean;
  readAt?: string | null;
  readByUid?: string | null;
  readByName?: string | null;
}> {
  return callAdminEndpoint('markSupportCaseRead', input);
}

export async function fetchSupportCase(caseId: string): Promise<SupportCase | null> {
  const res = await callAdminEndpoint<{ case?: SupportCase | null }>('getSupportCase', { caseId });
  return res.case ?? null;
}

const attachmentCache = new Map<string, SupportAttachmentPayload>();

export function parseAttachmentPath(
  attachmentPath: string
): { caseId: string; attachmentId: string } | null {
  const match = /^supportReports\/([a-zA-Z0-9_-]{1,128})\/attachments\/([a-zA-Z0-9_-]{1,128})$/.exec(
    attachmentPath.trim()
  );
  if (!match) return null;
  return { caseId: match[1], attachmentId: match[2] };
}

export async function fetchSupportAttachment(params: {
  caseId: string;
  attachmentId: string;
  attachmentPath?: string;
}): Promise<SupportAttachmentPayload> {
  const cacheKey =
    params.attachmentPath?.trim() ||
    `supportReports/${params.caseId}/attachments/${params.attachmentId}`;
  const cached = attachmentCache.get(cacheKey);
  if (cached) return cached;

  const payload = await callAdminEndpoint<SupportAttachmentPayload>('getSupportAttachment', {
    caseId: params.caseId,
    attachmentId: params.attachmentId,
  });
  attachmentCache.set(cacheKey, payload);
  return payload;
}

export async function invokeIssueStrictOverride(input: {
  caseId: string;
  reason?: string;
}): Promise<{
  caseId: string;
  overrideId: string;
  plainKey: string;
  keyHint: string;
  issuedAtMillis: number;
  expiresAtMillis: number;
  activeOverrideSummary: ActiveOverrideSummary;
  status: SupportStatus;
  reply: SupportReply;
}> {
  return callAdminEndpoint('issueStrictOverride', input);
}

export async function invokeRevokeStrictOverride(input: {
  caseId: string;
  overrideId?: string;
  appendReply?: boolean;
}): Promise<{
  caseId: string;
  overrideId: string;
  activeOverrideSummary: ActiveOverrideSummary;
  reply?: SupportReply;
}> {
  return callAdminEndpoint('revokeStrictOverride', input);
}

export async function invokeReplySupportCase(input: {
  caseId: string;
  message: string;
  nextStatus?: SupportStatus;
}): Promise<{
  caseId?: string;
  reply?: SupportReply;
  status?: SupportStatus;
  pushStatus?: string;
  pushNote?: string;
}> {
  return callAdminEndpoint('replySupportCase', input);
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
  try {
    const res = await callAdminEndpoint<{ administrators?: AdminProfile[] }>('listAdministrators', {});
    const rows = Array.isArray(res.administrators) ? res.administrators : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} administrator(s).` : 'No administrator documents returned.',
      source: 'API /listAdministrators',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: 'API /listAdministrators',
    };
  }
}

export async function fetchAuditLogs(maxRows = 100): Promise<QueryOutcome<AuditLogEntry[]>> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(maxRows)));
  try {
    const res = await callAdminEndpoint<{ logs?: AuditLogEntry[] }>('listAuditLogs', {
      limit: safeLimit,
    });
    const rows = Array.isArray(res.logs) ? res.logs : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} audit event(s).` : 'No audit log entries recorded yet.',
      source: 'API /listAuditLogs',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: 'API /listAuditLogs',
    };
  }
}

export async function fetchNotificationHistory(maxRows = 50): Promise<QueryOutcome<NotificationRecord[]>> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(maxRows)));
  try {
    const res = await callAdminEndpoint<{ notifications?: NotificationRecord[] }>(
      'listNotificationHistory',
      { limit: safeLimit }
    );
    const rows = Array.isArray(res.notifications) ? res.notifications : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} notification record(s).` : 'No notification dispatch logs found yet.',
      source: 'API /listNotificationHistory',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: 'API /listNotificationHistory',
    };
  }
}

export async function fetchAppConfiguration(): Promise<QueryOutcome<AppConfiguration | null>> {
  try {
    const res = await callAdminEndpoint<{ configuration?: AppConfiguration | null }>(
      'getAppConfiguration',
      {}
    );
    if (!res.configuration) {
      return {
        data: null,
        availability: 'empty',
        message: 'No global server-controlled configuration document exists yet.',
        source: 'API /getAppConfiguration',
      };
    }
    return {
      data: res.configuration,
      availability: 'live',
      message: 'Loaded live configuration from Firebase.',
      source: 'API /getAppConfiguration',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: null,
      availability: classified.availability,
      message: classified.message,
      source: 'API /getAppConfiguration',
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

export async function fetchCommunityPosts(maxRows = 100): Promise<QueryOutcome<CommunityPost[]>> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(maxRows)));
  try {
    const res = await callAdminEndpoint<{ posts?: CommunityPost[]; totalCount?: number }>(
      'listCommunityPosts',
      { limit: safeLimit }
    );
    const rows = Array.isArray(res.posts) ? res.posts : [];
    return {
      data: rows,
      availability: rows.length > 0 ? 'live' : 'empty',
      message: rows.length > 0 ? `Loaded ${rows.length} post(s).` : 'No community posts yet.',
      source: 'API /listCommunityPosts',
    };
  } catch (error) {
    const classified = classifyError(error);
    return {
      data: [],
      availability: classified.availability,
      message: classified.message,
      source: 'API /listCommunityPosts',
    };
  }
}

const communityImageCache = new Map<string, CommunityPostImagePayload>();

export async function fetchCommunityPostImage(
  postId: string,
  imageId: string
): Promise<CommunityPostImagePayload> {
  const key = `communityPosts/${postId}/images/${imageId}`;
  const cached = communityImageCache.get(key);
  if (cached) return cached;

  const payload = await callAdminEndpoint<CommunityPostImagePayload>('getCommunityPostImage', {
    postId,
    imageId,
  });
  communityImageCache.set(key, payload);
  return payload;
}

export async function fetchCommunityPostComments(postId: string): Promise<CommunityComment[]> {
  const res = await callAdminEndpoint<{ comments?: CommunityComment[] }>('getCommunityPostComments', {
    postId,
  });
  return Array.isArray(res.comments) ? res.comments : [];
}

export async function invokeModerateCommunityPost(input: {
  postId: string;
  action: 'hide' | 'restore' | 'delete';
  note?: string;
  notifyAuthor?: boolean;
}): Promise<{
  postId: string;
  action: 'hide' | 'restore' | 'delete';
  status: 'ACTIVE' | 'HIDDEN' | 'DELETED';
  imageDeleted: boolean;
  notificationSent: boolean;
}> {
  return callAdminEndpoint('moderateCommunityPost', input);
}

export async function invokeDeleteCommunityComment(input: {
  postId: string;
  commentId: string;
  note?: string;
  notifyAuthor?: boolean;
}): Promise<{
  postId: string;
  commentId: string;
  deleted: boolean;
  notificationSent: boolean;
}> {
  return callAdminEndpoint('deleteCommunityComment', input);
}

export async function invokeModerateCommunityReport(input: {
  reportId: string;
  action: 'under_review' | 'resolve_report' | 'dismiss_report' | 'delete_post' | 'delete_comment';
  postId?: string;
  commentId?: string;
  decisionNote?: string;
  resolutionNote?: string;
  notifyUser?: boolean;
}): Promise<{
  reportId?: string;
  status?: CommunityReportStatus | string;
  action?: string;
  decisionNote?: string;
  moderationHistory?: ModerationHistoryEntry[];
  contentDeleted?: boolean;
  imageDeleted?: boolean;
  alreadyMissing?: boolean;
  notificationSent?: boolean;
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

export async function fetchSupportAssistantConfig(): Promise<{
  config: SupportAssistantConfig;
  isDefault: boolean;
  aiConfigured: boolean;
}> {
  return callAdminEndpoint('getSupportAssistantConfig', {});
}

export async function invokeUpdateSupportAssistantConfig(input: {
  enabled: boolean;
  tone: AssistantTone;
  knowledgeBase: string;
  escalationRules: string;
  signature: string;
}): Promise<{ config: SupportAssistantConfig }> {
  return callAdminEndpoint('updateSupportAssistantConfig', input);
}

export async function invokeDraftSupportReply(input: {
  caseId: string;
  adminHint?: string;
  tone?: AssistantTone;
}): Promise<{
  caseId: string;
  draftReply: string;
  suggestedStatus: 'waiting_user' | 'in_progress' | 'resolved';
  needsHumanFollowUp: boolean;
  reason: string;
  tone: AssistantTone;
}> {
  return callAdminEndpoint('draftSupportReply', input);
}
