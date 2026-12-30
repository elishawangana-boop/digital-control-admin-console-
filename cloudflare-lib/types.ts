export const PROJECT_ID = 'gen-lang-client-0268692725';
export const DATABASE_ID = 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98';

export type AdminRole = 'owner' | 'support';

export type PermissionKey =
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

export const ALL_PERMISSION_KEYS = new Set<PermissionKey>([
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

export const SUPPORT_ALLOWED_PERMISSIONS = new Set<PermissionKey>([
  'dashboard.view',
  'diagnostics.view',
  'support.manage',
]);

export const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const VERSION_PATTERN = /^[a-zA-Z0-9._-]{0,32}$/;

export const VALID_STATUSES = new Set(['open', 'in_progress', 'waiting_user', 'resolved', 'closed']);
export const VALID_PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
export const VALID_AUDIENCES = new Set(['all_users', 'active_users', 'specific_user']);

export const ALLOWED_COLLECTIONS = new Set([
  'admins',
  'adminAuditLogs',
  'supportCases',
  'supportReports',
  'appConfiguration',
  'notificationHistory',
  'users',
  'communityReports',
  'communityPosts',
  'communityAnnouncements',
  'communityNotifications',
  'adminInvites',
]);

export const LOGIN_AUDIT_THROTTLE_MS = 15 * 60 * 1000;
export const DENIED_AUDIT_THROTTLE_MS = 5 * 60 * 1000;
export const MAX_JSON_BODY_BYTES = 64 * 1024;

export interface CloudflareEnv {
  GCP_SERVICE_ACCOUNT_EMAIL?: string;
  GCP_SERVICE_ACCOUNT_PRIVATE_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  FIRESTORE_DATABASE_ID?: string;
  ALLOWED_ORIGINS?: string;
  GEMINI_API_KEY?: string;
}

export interface PagesFunctionContext {
  request: Request;
  env: CloudflareEnv;
}

export interface VerifiedToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  authTime?: number;
  issuedAt?: number;
}

export interface VerifiedAdmin {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
  permissions: PermissionKey[];
}

export type ApiErrorCode =
  | 'unauthenticated'
  | 'permission-denied'
  | 'invalid-argument'
  | 'not-found'
  | 'already-exists'
  | 'failed-precondition'
  | 'internal';

const ERROR_HTTP_STATUS: Record<ApiErrorCode, number> = {
  unauthenticated: 401,
  'permission-denied': 403,
  'invalid-argument': 400,
  'not-found': 404,
  'already-exists': 409,
  'failed-precondition': 412,
  internal: 500,
};

export class ApiError extends Error {
  public readonly code: ApiErrorCode;
  public readonly status: number;

  constructor(code: ApiErrorCode, message: string, statusOverride?: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = statusOverride ?? ERROR_HTTP_STATUS[code];
  }
}
