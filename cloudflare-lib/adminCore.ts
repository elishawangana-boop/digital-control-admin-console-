import { randomUuid } from './crypto';
import { FirestoreRestClient, SERVER_TIMESTAMP } from './firestoreRest';
import { extractBearerToken, getGoogleAccessToken, verifyFirebaseIdToken } from './googleAuth';
import { IdentityToolkitClient } from './identityToolkit';
import {
  ALL_PERMISSION_KEYS,
  ApiError,
  DATABASE_ID,
  DENIED_AUDIT_THROTTLE_MS,
  ID_PATTERN,
  MAX_JSON_BODY_BYTES,
  PROJECT_ID,
  SUPPORT_ALLOWED_PERMISSIONS,
  type AdminRole,
  type CloudflareEnv,
  type PagesFunctionContext,
  type PermissionKey,
  type VerifiedAdmin,
  type VerifiedToken,
} from './types';

export interface AdminRequestContext {
  token: VerifiedToken;
  payload: Record<string, unknown>;
  db: FirestoreRestClient;
  auth: IdentityToolkitClient;
  accessToken: string;
  env: CloudflareEnv;
}

const recentDeniedLogs = new Map<string, number>();

export function assertTargetConfig(env: CloudflareEnv): void {
  const configuredProject = env.FIREBASE_PROJECT_ID?.trim();
  if (configuredProject && configuredProject !== PROJECT_ID) {
    throw new ApiError(
      'failed-precondition',
      `Refusing to run: FIREBASE_PROJECT_ID mismatch (expected "${PROJECT_ID}").`
    );
  }
  const configuredDb = env.FIRESTORE_DATABASE_ID?.trim();
  if (configuredDb && configuredDb !== DATABASE_ID) {
    throw new ApiError(
      'failed-precondition',
      `Refusing to run: FIRESTORE_DATABASE_ID mismatch (expected "${DATABASE_ID}").`
    );
  }
}

function getAllowedOrigin(request: Request, env: CloudflareEnv): {
  allowed: boolean;
  originHeader: string | null;
} {
  const origin = request.headers.get('Origin');
  if (!origin) {
    return { allowed: true, originHeader: null };
  }

  const requestOrigin = new URL(request.url).origin;
  if (origin === requestOrigin) {
    return { allowed: true, originHeader: origin };
  }

  const extra = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (extra.includes(origin)) {
    return { allowed: true, originHeader: origin };
  }

  return { allowed: false, originHeader: null };
}

function buildHeaders(originHeader: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  };
  if (originHeader) {
    headers['Access-Control-Allow-Origin'] = originHeader;
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  originHeader: string | null
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildHeaders(originHeader),
  });
}

async function parseJsonPayload(request: Request): Promise<Record<string, unknown>> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength) {
    const parsedLen = Number(contentLength);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_JSON_BODY_BYTES) {
      throw new ApiError('invalid-argument', 'Request payload exceeds maximum allowed size.');
    }
  }

  const rawText = await request.text();
  if (!rawText.trim()) {
    return {};
  }
  if (new TextEncoder().encode(rawText).byteLength > MAX_JSON_BODY_BYTES) {
    throw new ApiError('invalid-argument', 'Request payload exceeds maximum allowed size.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ApiError('invalid-argument', 'Request body must be valid JSON.');
  }

  // Accept either direct JSON object or callable-style { data: { ... } }.
  const candidate =
    isPlainObject(parsed) &&
    Object.keys(parsed).length === 1 &&
    'data' in parsed &&
    (isPlainObject(parsed.data) || parsed.data === null || parsed.data === undefined)
      ? parsed.data ?? {}
      : parsed;

  return requirePayloadObject(candidate);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requirePayloadObject(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) {
    throw new ApiError('invalid-argument', 'Request payload must be a JSON object.');
  }
  return raw;
}

export function requireString(
  value: unknown,
  fieldName: string,
  minLen: number,
  maxLen: number
): string {
  if (typeof value !== 'string') {
    throw new ApiError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new ApiError(
      'invalid-argument',
      `${fieldName} must be between ${minLen} and ${maxLen} characters.`
    );
  }
  return trimmed;
}

export function optionalString(
  value: unknown,
  fieldName: string,
  maxLen: number
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new ApiError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new ApiError('invalid-argument', `${fieldName} cannot exceed ${maxLen} characters.`);
  }
  return trimmed;
}

export function requireStrictBoolean(value: unknown, fieldName: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ApiError('invalid-argument', `${fieldName} must be a boolean.`);
  }
  return value;
}

export function requireValidId(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new ApiError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (!ID_PATTERN.test(trimmed)) {
    throw new ApiError('invalid-argument', `Invalid ${fieldName}.`);
  }
  return trimmed;
}

export function requireSupportPermissions(raw: unknown): PermissionKey[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ApiError('invalid-argument', 'Assign at least one valid Support permission.');
  }
  const deduped = new Set<PermissionKey>();
  for (const item of raw) {
    if (typeof item !== 'string' || !SUPPORT_ALLOWED_PERMISSIONS.has(item as PermissionKey)) {
      throw new ApiError(
        'invalid-argument',
        `Permission "${String(item)}" is not assignable to Support Administrators.`
      );
    }
    deduped.add(item as PermissionKey);
  }
  return Array.from(deduped);
}

function shouldWriteDeniedAudit(uid: string, action: string): boolean {
  const key = `${uid}:${action}`;
  const now = Date.now();
  const prev = recentDeniedLogs.get(key) ?? 0;
  if (now - prev < DENIED_AUDIT_THROTTLE_MS) {
    return false;
  }
  if (recentDeniedLogs.size > 500) {
    recentDeniedLogs.clear();
  }
  recentDeniedLogs.set(key, now);
  return true;
}

export async function ensureUserExists(ctx: AdminRequestContext, userId: string): Promise<void> {
  const authUser = await ctx.auth.getUserByUid(userId).catch(() => null);
  if (authUser) return;
  const userSnap = await ctx.db.get('users', userId);
  if (!userSnap.exists) {
    throw new ApiError('not-found', `User "${userId}" was not found in Firebase Auth or /users.`);
  }
}

export async function writeAuditLog(
  db: FirestoreRestClient,
  params: {
    actorUid: string;
    actorEmail?: string;
    actorRole: AdminRole | 'system';
    action: string;
    targetResource: string;
    result: 'success' | 'denied' | 'failure';
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  const eventId = randomUuid();
  await db.create('adminAuditLogs', eventId, {
    eventId,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail ?? null,
    actorRole: params.actorRole,
    action: params.action,
    targetResource: params.targetResource,
    result: params.result,
    metadata: params.metadata ?? {},
    timestamp: SERVER_TIMESTAMP,
  });
}

export async function requireActiveAdmin(
  ctx: AdminRequestContext,
  requiredPermission?: PermissionKey
): Promise<{ admin: VerifiedAdmin; lastLoginMs: number | null }> {
  if (!ctx.token.emailVerified) {
    throw new ApiError('permission-denied', 'A verified email address is required.');
  }

  const uid = ctx.token.uid;
  const snap = await ctx.db.get('admins', uid);
  if (!snap.exists || !snap.data) {
    const detail = snap.statusMessage ? ` (${snap.statusMessage})` : '';
    throw new ApiError(
      'permission-denied',
      `No administrator record found at /admins/${uid} in database ${DATABASE_ID}.${detail}`
    );
  }

  const data = snap.data;
  if (data.uid !== uid) {
    throw new ApiError(
      'permission-denied',
      'Administrator record UID does not match authenticated user.'
    );
  }
  if (
    typeof ctx.token.email !== 'string' ||
    !ctx.token.email ||
    typeof data.email !== 'string' ||
    data.email.trim().toLowerCase() !== ctx.token.email.trim().toLowerCase()
  ) {
    throw new ApiError(
      'permission-denied',
      'Administrator record email does not match authenticated account.'
    );
  }
  if (data.role !== 'owner' && data.role !== 'support') {
    throw new ApiError('permission-denied', 'Administrator record has an invalid role.');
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
      await writeAuditLog(ctx.db, {
        actorUid: uid,
        actorEmail: ctx.token.email,
        actorRole: role,
        action: requiredPermission ?? 'admin.access',
        targetResource: `admins/${uid}`,
        result: 'denied',
        metadata: { reason: 'inactive_account' },
      });
    }
    throw new ApiError('permission-denied', 'Administrator account is deactivated.');
  }

  if (requiredPermission && role !== 'owner' && !rawPermissions.includes(requiredPermission)) {
    if (shouldWriteDeniedAudit(uid, requiredPermission)) {
      await writeAuditLog(ctx.db, {
        actorUid: uid,
        actorEmail: ctx.token.email,
        actorRole: role,
        action: requiredPermission,
        targetResource: `permission/${requiredPermission}`,
        result: 'denied',
        metadata: { reason: 'missing_permission' },
      });
    }
    throw new ApiError('permission-denied', `Missing required permission: ${requiredPermission}`);
  }

  const lastLoginMs =
    typeof data.lastLoginAt === 'string' && Number.isFinite(Date.parse(data.lastLoginAt))
      ? Date.parse(data.lastLoginAt)
      : null;

  return {
    admin: {
      uid,
      email: typeof data.email === 'string' ? data.email : ctx.token.email,
      displayName: typeof data.displayName === 'string' ? data.displayName : 'Administrator',
      role,
      active,
      permissions: rawPermissions,
    },
    lastLoginMs,
  };
}

export function requireOwner(admin: VerifiedAdmin): void {
  if (admin.role !== 'owner') {
    throw new ApiError(
      'permission-denied',
      'This operation requires Owner Administrator privileges.'
    );
  }
}

export function createAdminHandler(
  handler: (ctx: AdminRequestContext) => Promise<unknown>
): {
  onRequestOptions: (context: PagesFunctionContext) => Response;
  onRequestPost: (context: PagesFunctionContext) => Promise<Response>;
} {
  const onRequestOptions = (context: PagesFunctionContext): Response => {
    const { allowed, originHeader } = getAllowedOrigin(context.request, context.env);
    if (!allowed) {
      return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    }
    return new Response(null, { status: 204, headers: buildHeaders(originHeader) });
  };

  const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
    const { allowed, originHeader } = getAllowedOrigin(context.request, context.env);
    if (!allowed) {
      return jsonResponse(
        { error: { code: 'permission-denied', message: 'Cross-origin request denied.' } },
        403,
        null
      );
    }

    try {
      assertTargetConfig(context.env);
      const idToken = extractBearerToken(context.request);
      const token = await verifyFirebaseIdToken(idToken, PROJECT_ID);
      const payload = await parseJsonPayload(context.request);
      const accessToken = await getGoogleAccessToken(context.env);
      const db = new FirestoreRestClient(PROJECT_ID, DATABASE_ID, accessToken);
      const auth = new IdentityToolkitClient(PROJECT_ID, accessToken);

      const data = await handler({ token, payload, db, auth, accessToken, env: context.env });
      return jsonResponse({ data }, 200, originHeader);
    } catch (error) {
      if (error instanceof ApiError) {
        return jsonResponse(
          { error: { code: error.code, message: error.message } },
          error.status,
          originHeader
        );
      }
      return jsonResponse(
        { error: { code: 'internal', message: 'An unexpected server error occurred.' } },
        500,
        originHeader
      );
    }
  };

  return { onRequestOptions, onRequestPost };
}

/**
 * Handler wrapper for signed-in non-admin app users (e.g. Android in-app support form).
 * Still verifies Firebase ID token signature, expiry, issuer, audience, and project target.
 * Never grants access to /admins or privileged endpoints.
 */
export function createAuthenticatedUserHandler(
  handler: (ctx: {
    token: VerifiedToken;
    payload: Record<string, unknown>;
    db: FirestoreRestClient;
  }) => Promise<unknown>
): {
  onRequestOptions: (context: PagesFunctionContext) => Response;
  onRequestPost: (context: PagesFunctionContext) => Promise<Response>;
} {
  const onRequestOptions = (context: PagesFunctionContext): Response => {
    const { allowed, originHeader } = getAllowedOrigin(context.request, context.env);
    if (!allowed) {
      return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
    }
    return new Response(null, { status: 204, headers: buildHeaders(originHeader) });
  };

  const onRequestPost = async (context: PagesFunctionContext): Promise<Response> => {
    const { allowed, originHeader } = getAllowedOrigin(context.request, context.env);
    if (!allowed) {
      return jsonResponse(
        { error: { code: 'permission-denied', message: 'Cross-origin request denied.' } },
        403,
        null
      );
    }

    try {
      assertTargetConfig(context.env);
      const idToken = extractBearerToken(context.request);
      const token = await verifyFirebaseIdToken(idToken, PROJECT_ID);
      if (!token.uid) {
        throw new ApiError('unauthenticated', 'Valid authenticated user token is required.');
      }
      const payload = await parseJsonPayload(context.request);
      const accessToken = await getGoogleAccessToken(context.env);
      const db = new FirestoreRestClient(PROJECT_ID, DATABASE_ID, accessToken);

      const data = await handler({ token, payload, db });
      return jsonResponse({ data }, 200, originHeader);
    } catch (error) {
      if (error instanceof ApiError) {
        return jsonResponse(
          { error: { code: error.code, message: error.message } },
          error.status,
          originHeader
        );
      }
      return jsonResponse(
        { error: { code: 'internal', message: 'An unexpected server error occurred.' } },
        500,
        originHeader
      );
    }
  };

  return { onRequestOptions, onRequestPost };
}
