export type NormalizedSupportStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_user'
  | 'resolved'
  | 'closed';

export type AndroidReportStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type NormalizedSupportPriority = 'low' | 'normal' | 'high' | 'urgent';
export type SupportCollectionName = 'supportCases' | 'supportReports';

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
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

export function parseSupportReplies(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      id: typeof item.id === 'string' ? item.id : '',
      senderRole: item.senderRole === 'user' ? ('user' as const) : ('admin' as const),
      senderName: typeof item.senderName === 'string' ? item.senderName : 'Support',
      body: typeof item.body === 'string' ? item.body : '',
      createdAt: toIso(item.createdAt),
    }))
    .filter((item) => item.body.trim().length > 0);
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
  const userId =
    firstNonEmptyString(data, ['userId', 'uid', 'reporterUid', 'reporterId']) ?? '';
  const userEmail = firstNonEmptyString(data, ['userEmail', 'email', 'reporterEmail']);
  const notes = firstNonEmptyString(
    data,
    isAndroidReport ? ['adminNote', 'internalNotes'] : ['internalNotes', 'adminNote']
  );
  const createdAt = toIso(data.createdAt);
  const updatedAt = toIso(data.updatedAt ?? data.createdAt);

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
