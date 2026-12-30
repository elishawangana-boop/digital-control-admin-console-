import { sha256Hex } from './crypto';
import { ApiError } from './types';

/**
 * Unambiguous alphabet matching Android SupportOverridePolicy.kt (excludes 0, O, 1, I).
 */
export const OVERRIDE_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const OVERRIDE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ATTACHMENT_DATA_URL_CHARS = 500_000;

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const DATA_URL_IMAGE_PATTERN = /^data:(image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/;

export function generateOverrideId(): string {
  return `ovr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/**
 * Generates a key in format DC-SUP-XXXX-XXXX using OVERRIDE_KEY_ALPHABET.
 * Since 256 is an exact multiple of 32 (alphabet length), masking with 31 is unbiased.
 */
export function generateOverrideKey(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += OVERRIDE_KEY_ALPHABET[bytes[i] & 31];
  }
  return `DC-SUP-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function canonicalizeOverrideKey(plainKey: string): string {
  return plainKey.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
}

export function computeOverrideKeyHint(plainKey: string): string {
  const canonical = canonicalizeOverrideKey(plainKey);
  return `DC-SUP-••••-${canonical.slice(-4)}`;
}

export function randomSaltHex(byteCount = 16): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes salted SHA-256 hash matching Android SupportOverridePolicy.kt bit-for-bit:
 *   preimage = `${saltHex}:dc_support_override:${targetUid}:${overrideId}:${canonicalKey}`
 *   keyHash  = `sha256$${saltHex}$${digestHex}`
 */
export async function computeOverrideKeyHash(params: {
  saltHex: string;
  targetUid: string;
  overrideId: string;
  plainKey: string;
}): Promise<string> {
  const canonicalKey = canonicalizeOverrideKey(params.plainKey);
  const preimage = `${params.saltHex}:dc_support_override:${params.targetUid}:${params.overrideId}:${canonicalKey}`;
  const digestHex = await sha256Hex(preimage);
  return `sha256$${params.saltHex}$${digestHex}`;
}

export const OVERRIDE_COOLDOWN_DAYS = 30;

export function buildOverrideIssuedMessage(plainKey: string): string {
  return `Your single-use 24-hour Support Override Key is: ${plainKey}. Open the Modes tab, tap "Active Strict Mode Lock" 5 times, and enter this key to deactivate Strict Mode. Please note: Support Override Keys are offered only once every ${OVERRIDE_COOLDOWN_DAYS} days (a full ${OVERRIDE_COOLDOWN_DAYS} days from your last key, not the start of a new calendar month).`;
}

export function validateAttachmentDataUrl(
  rawDataUrl: unknown,
  declaredMimeType?: unknown
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; dataUrl: string } {
  if (typeof rawDataUrl !== 'string' || rawDataUrl.length === 0) {
    throw new ApiError('not-found', 'Screenshot payload is missing or empty.');
  }
  if (rawDataUrl.length > MAX_ATTACHMENT_DATA_URL_CHARS) {
    throw new ApiError('failed-precondition', 'Screenshot exceeds the maximum allowed size.');
  }
  const match = DATA_URL_IMAGE_PATTERN.exec(rawDataUrl);
  if (!match) {
    throw new ApiError('failed-precondition', 'Screenshot format is not a supported image (JPEG, PNG, or WebP).');
  }
  const mimeType = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
  if (
    typeof declaredMimeType === 'string' &&
    declaredMimeType.trim() &&
    declaredMimeType.trim().toLowerCase() !== mimeType
  ) {
    throw new ApiError('failed-precondition', 'Screenshot MIME type does not match its payload.');
  }
  return { mimeType, dataUrl: rawDataUrl };
}
