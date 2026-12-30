export type NormalizedSupportStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_user'
  | 'resolved'
  | 'closed';

export type AndroidReportStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type NormalizedSupportPriority = 'low' | 'normal' | 'high' | 'urgent';
export type SupportCollectionName = 'supportCases' | 'supportReports';
export type SupportReplyKind = 'TEXT' | 'STRICT_OVERRIDE_ISSUED' | 'STRICT_OVERRIDE_REDEEMED';
export type OverrideStatus = 'ACTIVE' | 'CONSUMED' | 'REVOKED' | 'EXPIRED';

export interface ParsedSupportAttachment {
  id: string;
  type: 'IMAGE';
  storageMode: 'FIRESTORE' | 'URL';
  attachmentPath?: string;
  downloadUrl?: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
}

export interface ParsedActiveOverrideSummary {
  overrideId: string;
  status: OverrideStatus;
  keyHint: string;
  expiresAtMillis: number;
  issuedAtMillis: number;
  consumedAtMillis?: number | null;
  consumedVia?: string | null;
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{10,16}$/.test(trimmed)) {
      const ms = Number(trimmed);
      return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
    }
    return trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

function toMillis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{10,16}$/.test(trimmed)) {
      const ms = Number(trimmed);
      return Number.isFinite(ms) ? Math.trunc(ms) : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function firstNonEmptyString(data: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = data[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

export function extractTargetUserId(data: Record<string, unknown>): string {
  return firstNonEmptyString(data, ['reporterId', 'userId', 'uid', 'reporterUid']) ?? '';
}

export function normalizeSupportStatus(raw: unknown): NormalizedSupportStatus {
  const value = String(raw ?? 'open').trim().toLowerCase();
  if (
    value === 'open' ||
    value === 'in_progress' ||
    value === 'waiting_user' ||
    value === 'resolved' ||
    value === 'closed'
  ) {
    return value;
  }
  return 'open';
}

export function toAndroidReportStatus(status: NormalizedSupportStatus | string): AndroidReportStatus {
  const normalized = normalizeSupportStatus(status);
  if (normalized === 'resolved') return 'RESOLVED';
  if (normalized === 'closed') return 'CLOSED';
  if (normalized === 'in_progress' || normalized === 'waiting_user') return 'IN_PROGRESS';
  return 'OPEN';
}

export function normalizeSupportPriority(raw: unknown): NormalizedSupportPriority {
  const value = String(raw ?? 'normal').trim().toLowerCase();
  if (value === 'low' || value === 'normal' || value === 'high' || value === 'urgent') {
    return value;
  }
  return 'normal';
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

export function parseSupportAttachments(raw: unknown): ParsedSupportAttachment[] {
  if (!Array.isArray(raw)) return [];
  const results: ParsedSupportAttachment[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const attachmentPath =
      typeof obj.attachmentPath === 'string' && obj.attachmentPath.trim()
        ? obj.attachmentPath.trim()
        : undefined;
    const downloadUrl = safeHttpsUrl(obj.downloadUrl);
    if (!attachmentPath && !downloadUrl) continue;

    const mimeType =
      typeof obj.mimeType === 'string' && obj.mimeType.trim()
        ? obj.mimeType.trim().toLowerCase()
        : 'image/jpeg';
    const sizeBytes =
      typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes >= 0
        ? Math.trunc(obj.sizeBytes)
        : 0;
    const fileName =
      typeof obj.fileName === 'string' && obj.fileName.trim()
        ? obj.fileName.trim().slice(0, 160)
        : id || 'screenshot.jpg';

    results.push({
      id: id || attachmentPath?.split('/').pop() || fileName,
      type: 'IMAGE',
      storageMode: attachmentPath ? 'FIRESTORE' : 'URL',
      ...(attachmentPath ? { attachmentPath } : {}),
      ...(downloadUrl ? { downloadUrl } : {}),
      mimeType,
      sizeBytes,
      fileName,
    });
  }
  return results;
}

export function parseActiveOverrideSummary(raw: unknown): ParsedActiveOverrideSummary | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const overrideId = typeof obj.overrideId === 'string' ? obj.overrideId.trim() : '';
  const keyHint = typeof obj.keyHint === 'string' ? obj.keyHint.trim() : '';
  if (!overrideId || !keyHint) return null;

  const rawStatus = String(obj.status ?? 'ACTIVE').trim().toUpperCase();
  const status: OverrideStatus =
    rawStatus === 'CONSUMED' || rawStatus === 'REVOKED' || rawStatus === 'EXPIRED'
      ? rawStatus
      : 'ACTIVE';

  const expiresAtMillis = toMillis(obj.expiresAtMillis) ?? 0;
  const issuedAtMillis = toMillis(obj.issuedAtMillis) ?? 0;
  const consumedAtMillis = toMillis(obj.consumedAtMillis);
  const consumedVia =
    typeof obj.consumedVia === 'string' && obj.consumedVia.trim()
      ? obj.consumedVia.trim()
      : null;

  return {
    overrideId,
    status,
    keyHint,
    expiresAtMillis,
    issuedAtMillis,
    ...(consumedAtMillis !== null ? { consumedAtMillis } : {}),
    ...(consumedVia ? { consumedVia } : {}),
  };
}

function normalizeReplyKind(raw: unknown): SupportReplyKind {
  const upper = String(raw ?? 'TEXT').trim().toUpperCase();
  if (upper === 'STRICT_OVERRIDE_ISSUED' || upper === 'STRICT_OVERRIDE_REDEEMED') {
    return upper;
  }
  return 'TEXT';
}

export function parseSupportReplies(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item, idx) => {
      const roleRaw = String(item.senderRole ?? 'ADMIN').trim().toLowerCase();
      const senderRole: 'admin' | 'user' = roleRaw === 'user' ? 'user' : 'admin';
      const senderName =
        firstNonEmptyString(item, ['sender', 'senderName']) ??
        (senderRole === 'user' ? 'User' : 'Digital Control Support');
      const body = typeof item.message === 'string'
        ? item.message
        : typeof item.body === 'string'
          ? item.body
          : '';
      const attachments = parseSupportAttachments(item.attachments);
      const kind = normalizeReplyKind(item.kind);
      const overrideId =
        typeof item.overrideId === 'string' && item.overrideId.trim()
          ? item.overrideId.trim()
          : undefined;
      const expiresAtMillis = toMillis(item.expiresAtMillis) ?? undefined;
      const keyHint =
        typeof item.keyHint === 'string' && item.keyHint.trim()
          ? item.keyHint.trim()
          : undefined;
      const senderId =
        firstNonEmptyString(item, ['senderId', 'senderUid']) ?? undefined;
      const createdAtIso = toIso(item.createdAt);

      return {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `rpl_${idx}_${createdAtIso ?? '0'}`,
        senderRole,
        senderName,
        ...(senderId ? { senderId } : {}),
        body,
        kind,
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(overrideId ? { overrideId } : {}),
        ...(expiresAtMillis ? { expiresAtMillis } : {}),
        ...(keyHint ? { keyHint } : {}),
        createdAt: createdAtIso,
      };
    })
    .filter((item) => item.body.trim().length > 0 || (item.attachments && item.attachments.length > 0));
}

/**
 * Normalizes a Firestore document from either /supportCases (Web Console schema)
 * or /supportReports (Android app schema) into the unified SupportCase API shape.
 */
export function mapSupportDocument(
  id: string,
  data: Record<string, unknown>,
  collectionName: SupportCollectionName
) {
  const isAndroidReport = collectionName === 'supportReports';
  const subject =
    firstNonEmptyString(data, ['subject', 'title', 'category', 'topic', 'issueType']) ??
    (isAndroidReport ? 'Android support report' : 'Untitled case');
  const description =
    firstNonEmptyString(data, ['description', 'message', 'details', 'body', 'issue']) ?? '';
  const userId = extractTargetUserId(data);
  const userEmail = firstNonEmptyString(data, ['userEmail', 'email', 'reporterEmail']);
  const notes = firstNonEmptyString(
    data,
    isAndroidReport ? ['adminNote', 'internalNotes'] : ['internalNotes', 'adminNote']
  );
  const createdAt = toIso(data.createdAt);
  const updatedAt = toIso(data.updatedAt ?? data.createdAt);

  const attachments = parseSupportAttachments(data.attachments);
  const activeOverrideSummary = parseActiveOverrideSummary(data.activeOverrideSummary);
  const replies = parseSupportReplies(data.replies);
  const lastReply = replies.length > 0 ? replies[replies.length - 1] : null;
  const lastReplyText =
    typeof data.lastReplyText === 'string' && data.lastReplyText.trim()
      ? data.lastReplyText.trim()
      : lastReply?.body;
  const lastReplyAt = toIso(data.lastReplyAt) ?? lastReply?.createdAt ?? null;
  const lastReplyRole = lastReply?.senderRole ?? (lastReplyAt || lastReplyText ? 'admin' : undefined);

  return {
    caseId: typeof data.caseId === 'string' && data.caseId.trim() ? data.caseId.trim() : id,
    userId,
    userEmail,
    subject,
    description,
    status: normalizeSupportStatus(data.status),
    priority: normalizeSupportPriority(data.priority ?? data.severity),
    source:
      typeof data.source === 'string' && data.source.trim()
        ? data.source.trim()
        : isAndroidReport
          ? 'supportReports'
          : undefined,
    assignedToUid: typeof data.assignedToUid === 'string' ? data.assignedToUid : undefined,
    assignedToName: typeof data.assignedToName === 'string' ? data.assignedToName : undefined,
    internalNotes: notes,
    attachments,
    activeOverrideSummary,
    replies,
    lastReplyText,
    lastReplyAt,
    lastReplyRole,
    readAt: toIso(data.readAt),
    readByUid: typeof data.readByUid === 'string' ? data.readByUid : undefined,
    readByName: typeof data.readByName === 'string' ? data.readByName : undefined,
    createdAt,
    updatedAt,
  };
}
