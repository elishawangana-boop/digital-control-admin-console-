import {
  base64UrlDecodeToString,
  importServiceAccountPrivateKey,
  signRs256Jwt,
  verifyRs256Signature,
} from './crypto';
import { ApiError, PROJECT_ID, type CloudflareEnv, type VerifiedToken } from './types';

const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const OAUTH_SCOPES =
  'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/firebase.messaging';

interface GoogleJwk extends JsonWebKey {
  kid?: string;
}

interface JwkCache {
  keys: Map<string, CryptoKey>;
  expiresAtMs: number;
}

interface AccessTokenCache {
  serviceAccountEmail: string;
  token: string;
  expiresAtMs: number;
}

let jwkCache: JwkCache | null = null;
let accessTokenCache: AccessTokenCache | null = null;

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 86400) : 3600;
}

async function fetchGooglePublicKeys(forceRefresh = false): Promise<Map<string, CryptoKey>> {
  const now = Date.now();
  if (!forceRefresh && jwkCache && jwkCache.expiresAtMs > now) {
    return jwkCache.keys;
  }

  const res = await fetch(GOOGLE_JWK_URL, { method: 'GET' });
  if (!res.ok) {
    throw new ApiError('internal', 'Unable to retrieve Google signing keys to verify token.');
  }

  const body = (await res.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new ApiError('internal', 'Google signing key response was empty.');
  }

  const map = new Map<string, CryptoKey>();
  for (const jwk of body.keys) {
    if (!jwk.kid) continue;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    map.set(jwk.kid, key);
  }

  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  jwkCache = {
    keys: map,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return map;
}

export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId: string = PROJECT_ID
): Promise<VerifiedToken> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ApiError('unauthenticated', 'Malformed authentication token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;

  try {
    header = JSON.parse(base64UrlDecodeToString(headerB64)) as { alg?: unknown; kid?: unknown };
    payload = JSON.parse(base64UrlDecodeToString(payloadB64)) as Record<string, unknown>;
  } catch {
    throw new ApiError('unauthenticated', 'Unable to decode authentication token.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new ApiError('unauthenticated', 'Unsupported authentication token signature.');
  }

  let keys = await fetchGooglePublicKeys(false);
  let publicKey = keys.get(header.kid);
  if (!publicKey) {
    keys = await fetchGooglePublicKeys(true);
    publicKey = keys.get(header.kid);
  }
  if (!publicKey) {
    throw new ApiError('unauthenticated', 'Authentication token signing key is not recognized.');
  }

  const sigValid = await verifyRs256Signature(
    `${headerB64}.${payloadB64}`,
    signatureB64,
    publicKey
  );
  if (!sigValid) {
    throw new ApiError('unauthenticated', 'Invalid authentication token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;

  if (payload.aud !== expectedProjectId || payload.iss !== expectedIssuer) {
    throw new ApiError('unauthenticated', 'Authentication token project mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new ApiError('unauthenticated', 'Authentication token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new ApiError('unauthenticated', 'Authentication token issue time is invalid.');
  }
  if (payload.auth_time !== undefined && (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 60)) {
    throw new ApiError('unauthenticated', 'Authentication time is invalid.');
  }

  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!uid || uid.length > 128) {
    throw new ApiError('unauthenticated', 'Authentication token is missing a valid user ID.');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const emailVerified = payload.email_verified === true;

  return {
    uid,
    email,
    emailVerified,
    authTime: typeof payload.auth_time === 'number' ? payload.auth_time : undefined,
    issuedAt: payload.iat,
  };
}

export function extractBearerToken(request: Request): string {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new ApiError('unauthenticated', 'Authentication is required.');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new ApiError('unauthenticated', 'Authentication token is missing.');
  }
  return token;
}

export async function getGoogleAccessToken(env: CloudflareEnv): Promise<string> {
  const email = env.GCP_SERVICE_ACCOUNT_EMAIL?.trim();
  const privateKeyPem = env.GCP_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();

  if (!email || !privateKeyPem) {
    throw new ApiError(
      'internal',
      'Server backend credentials are not configured yet (set GCP_SERVICE_ACCOUNT_EMAIL and GCP_SERVICE_ACCOUNT_PRIVATE_KEY in Cloudflare Pages).'
    );
  }

  const now = Date.now();
  if (
    accessTokenCache &&
    accessTokenCache.serviceAccountEmail === email &&
    accessTokenCache.expiresAtMs - 60_000 > now
  ) {
    return accessTokenCache.token;
  }

  let privateKey: CryptoKey;
  try {
    privateKey = await importServiceAccountPrivateKey(privateKeyPem);
  } catch {
    throw new ApiError('internal', 'Configured service account private key could not be parsed.');
  }

  const nowSec = Math.floor(now / 1000);
  const assertion = await signRs256Jwt(
    {
      iss: email,
      scope: OAUTH_SCOPES,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    },
    privateKey
  );

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new ApiError(
      'internal',
      'Failed to obtain Google Cloud access token from configured service account.'
    );
  }

  const tokenData = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new ApiError('internal', 'Google Cloud token endpoint did not return an access token.');
  }

  const expiresInSec = typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3600;
  accessTokenCache = {
    serviceAccountEmail: email,
    token: tokenData.access_token,
    expiresAtMs: now + expiresInSec * 1000,
  };
  return tokenData.access_token;
}
