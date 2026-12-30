import { randomUuid } from './crypto';
import { SERVER_TIMESTAMP, type FirestoreRestClient } from './firestoreRest';
import { ID_PATTERN } from './types';

export const MODERATION_ACTOR_NICKNAME = 'DigitalControl_Mod';
export const ACTOR_NICKNAME_PATTERN = /^[a-zA-Z0-9_]{3,24}$/;

export const SUPPORTED_COMMUNITY_TAGS = [
  'About to relapse',
  'Article',
  'Christian',
  'Dealing with urges',
  'Hindu',
  'I relapsed',
  "I'm new here",
  'Meme',
  'Motivation',
  'Muslim',
  'Need an accountability partner',
  'Question',
  'Random',
] as const;

export const LEGACY_COMMUNITY_TAGS = [
  'Habit Building',
  'Accountability',
  'Study Habits',
  'Digital Minimalism',
  'Personal Growth',
  'Recovery & Relapse',
  'Productivity',
  'Small Wins',
  'General Support',
] as const;

export type CanonicalReportReason =
  | 'INAPPROPRIATE_POST'
  | 'MISLEADING_INFO'
  | 'HARASSMENT'
  | 'SPAM'
  | 'OFFENSIVE_LANGUAGE'
  | 'IMPERSONATION'
  | 'INAPPROPRIATE_IMAGE'
  | 'ABUSIVE_COMMENT'
  | 'OTHER';

export const REPORT_REASON_LABELS: Record<CanonicalReportReason, string> = {
  INAPPROPRIATE_POST: 'Inappropriate post',
  MISLEADING_INFO: 'Misleading information',
  HARASSMENT: 'Harassment or bullying',
  SPAM: 'Spam or promotional ads',
  OFFENSIVE_LANGUAGE: 'Offensive language',
  IMPERSONATION: 'Fake account or impersonation',
  INAPPROPRIATE_IMAGE: 'Inappropriate image',
  ABUSIVE_COMMENT: 'Abusive comment',
  OTHER: 'Other guideline issue',
};

export type CanonicalReportStatus = 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED';
export type CommunityPostStatus = 'ACTIVE' | 'HIDDEN';
export type ReportTargetType = 'POST' | 'COMMENT';

export interface CommunityPoll {
  question: string;
  options: string[];
  voteCounts: number[];
  totalVotes: number;
}

export interface ModerationHistoryEntry {
  status: CanonicalReportStatus;
  action: string;
  note: string;
  moderatorId: string;
  atMillis: number;
}

export function toIsoString(value: unknown): string | null {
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

export function normalizeReportReason(raw: unknown): {
  code: CanonicalReportReason;
  label: string;
} {
  const upper = String(raw ?? 'OTHER').trim().toUpperCase();
  let code: CanonicalReportReason = 'OTHER';
  if (upper === 'INAPPROPRIATE_POST' || upper === 'INAPPROPRIATE') {
    code = 'INAPPROPRIATE_POST';
  } else if (upper === 'MISLEADING_INFO' || upper === 'MISINFORMATION') {
    code = 'MISLEADING_INFO';
  } else if (upper === 'HARASSMENT') {
    code = 'HARASSMENT';
  } else if (upper === 'SPAM') {
    code = 'SPAM';
  } else if (upper === 'OFFENSIVE_LANGUAGE') {
    code = 'OFFENSIVE_LANGUAGE';
  } else if (upper === 'IMPERSONATION') {
    code = 'IMPERSONATION';
  } else if (upper === 'INAPPROPRIATE_IMAGE') {
    code = 'INAPPROPRIATE_IMAGE';
  } else if (upper === 'ABUSIVE_COMMENT') {
    code = 'ABUSIVE_COMMENT';
  }
  return { code, label: REPORT_REASON_LABELS[code] };
}

export function normalizeReportStatus(raw: unknown): CanonicalReportStatus {
  const upper = String(raw ?? 'PENDING').trim().toUpperCase();
  if (upper === 'PENDING' || upper === 'OPEN') return 'PENDING';
  if (upper === 'UNDER_REVIEW') return 'UNDER_REVIEW';
  if (upper === 'RESOLVED' || upper === 'REVIEWED' || upper === 'REMOVED') return 'RESOLVED';
  if (upper === 'DISMISSED') return 'DISMISSED';
  return 'PENDING';
}

export function normalizeReportTargetType(raw: unknown, commentId?: string): ReportTargetType {
  const upper = String(raw ?? '').trim().toUpperCase();
  if (upper === 'COMMENT' || upper === 'COMMUNITY_COMMENT') return 'COMMENT';
  if (upper === 'POST' || upper === 'COMMUNITY_POST') return 'POST';
  if (commentId) return 'COMMENT';
  return 'POST';
}

export function normalizePostStatus(raw: unknown): CommunityPostStatus {
  const upper = String(raw ?? 'ACTIVE').trim().toUpperCase();
  return upper === 'HIDDEN' ? 'HIDDEN' : 'ACTIVE';
}

export function derivePostTitle(rawTitle: unknown, body: string): string {
  if (typeof rawTitle === 'string' && rawTitle.trim().length > 0) {
    return rawTitle.trim().slice(0, 100);
  }
  const firstLine = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return 'Untitled post';
  return firstLine.length > 80 ? `${firstLine.slice(0, 77).trimEnd()}…` : firstLine;
}

export function normalizePostTags(rawTags: unknown, legacyTopic: unknown): string[] {
  const collected: string[] = [];
  if (Array.isArray(rawTags)) {
    for (const item of rawTags) {
      if (typeof item === 'string' && item.trim().length > 0) {
        collected.push(item.trim());
      }
    }
  }
  if (collected.length === 0 && typeof legacyTopic === 'string' && legacyTopic.trim().length > 0) {
    collected.push(legacyTopic.trim());
  }
  return Array.from(new Set(collected)).slice(0, 3);
}

export function parsePoll(raw: unknown): CommunityPoll | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const question = typeof obj.question === 'string' ? obj.question.trim() : '';
  if (!question || !Array.isArray(obj.options)) return null;

  const options = obj.options
    .map((o) => (typeof o === 'string' ? o.trim() : ''))
    .filter((o) => o.length > 0);
  if (options.length === 0) return null;

  const rawCounts = Array.isArray(obj.voteCounts) ? obj.voteCounts : [];
  const voteCounts = options.map((_, i) => {
    const val = rawCounts[i];
    return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.trunc(val) : 0;
  });

  const computedTotal = voteCounts.reduce((acc, n) => acc + n, 0);
  const rawTotal =
    typeof obj.totalVotes === 'number' && Number.isFinite(obj.totalVotes) && obj.totalVotes >= 0
      ? Math.trunc(obj.totalVotes)
      : computedTotal;

  return {
    question,
    options,
    voteCounts,
    totalVotes: Math.max(computedTotal, rawTotal),
  };
}

export function parsePostImageRef(
  postId: string,
  data: Record<string, unknown>
): { imageId: string | null; imagePath: string | null } {
  const rawPath = typeof data.imagePath === 'string' ? data.imagePath.trim() : '';
  const rawId = typeof data.imageId === 'string' ? data.imageId.trim() : '';

  if (rawPath) {
    const match = /^communityPosts\/([a-zA-Z0-9_-]{1,128})\/images\/([a-zA-Z0-9_-]{1,128})$/.exec(
      rawPath
    );
    if (match) {
      return { imageId: match[2], imagePath: rawPath };
    }
  }
  if (rawId && ID_PATTERN.test(rawId) && ID_PATTERN.test(postId)) {
    return { imageId: rawId, imagePath: `communityPosts/${postId}/images/${rawId}` };
  }
  return { imageId: null, imagePath: null };
}

export function parseModerationHistory(raw: unknown): ModerationHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: ModerationHistoryEntry[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const status = normalizeReportStatus(obj.status);
    const action = typeof obj.action === 'string' ? obj.action.trim() : '';
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 300) : '';
    const moderatorId = typeof obj.moderatorId === 'string' ? obj.moderatorId.trim() : '';
    const atMillis =
      typeof obj.atMillis === 'number' && Number.isFinite(obj.atMillis)
        ? Math.trunc(obj.atMillis)
        : 0;
    if (!action && !note && atMillis === 0) continue;
    entries.push({ status, action, note, moderatorId, atMillis });
  }
  return entries.slice(-50);
}

/**
 * Strips any email addresses from public community author metadata and returns
 * a safe view of /communityPosts/{postId}.
 */
export function mapCommunityPost(postId: string, data: Record<string, unknown>) {
  const body = typeof data.body === 'string' ? data.body : '';
  const { imageId, imagePath } = parsePostImageRef(postId, data);

  return {
    postId,
    title: derivePostTitle(data.title, body),
    hasExplicitTitle: typeof data.title === 'string' && data.title.trim().length > 0,
    body,
    tags: normalizePostTags(data.tags, data.topic),
    legacyTopic: typeof data.topic === 'string' && data.topic.trim() ? data.topic.trim() : null,
    status: normalizePostStatus(data.status),
    authorId: typeof data.authorId === 'string' ? data.authorId.trim() : '',
    authorNickname:
      typeof data.authorNickname === 'string' && data.authorNickname.trim()
        ? data.authorNickname.trim()
        : 'Anonymous',
    imageId,
    imagePath,
    poll: parsePoll(data.poll),
    likeCount:
      typeof data.likeCount === 'number' && Number.isFinite(data.likeCount)
        ? Math.max(0, Math.trunc(data.likeCount))
        : 0,
    commentCount:
      typeof data.commentCount === 'number' && Number.isFinite(data.commentCount)
        ? Math.max(0, Math.trunc(data.commentCount))
        : 0,
    reportCount:
      typeof data.reportCount === 'number' && Number.isFinite(data.reportCount)
        ? Math.max(0, Math.trunc(data.reportCount))
        : 0,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    editedAt: toIsoString(data.editedAt),
  };
}

export function mapCommunityComment(commentId: string, postId: string, data: Record<string, unknown>) {
  return {
    commentId,
    postId,
    authorId: typeof data.authorId === 'string' ? data.authorId.trim() : '',
    authorNickname:
      typeof data.authorNickname === 'string' && data.authorNickname.trim()
        ? data.authorNickname.trim()
        : 'Anonymous',
    body: typeof data.body === 'string' ? data.body : '',
    parentCommentId:
      typeof data.parentCommentId === 'string' && data.parentCommentId.trim()
        ? data.parentCommentId.trim()
        : null,
    replyToNickname:
      typeof data.replyToNickname === 'string' && data.replyToNickname.trim()
        ? data.replyToNickname.trim()
        : null,
    reportCount:
      typeof data.reportCount === 'number' && Number.isFinite(data.reportCount)
        ? Math.max(0, Math.trunc(data.reportCount))
        : 0,
    createdAt: toIsoString(data.createdAt),
  };
}

/**
 * Maps /communityReports/{reportId} strictly without exposing user email addresses.
 */
export function mapCommunityReport(reportId: string, data: Record<string, unknown>) {
  const postId =
    typeof data.postId === 'string' && data.postId.trim() ? data.postId.trim() : undefined;
  const commentId =
    typeof data.commentId === 'string' && data.commentId.trim() ? data.commentId.trim() : undefined;
  const targetType = normalizeReportTargetType(data.targetType ?? data.type, commentId);
  const { code: reasonCode, label: reasonLabel } = normalizeReportReason(data.reason);
  const status = normalizeReportStatus(data.status);
  const rawDetails =
    typeof data.details === 'string'
      ? data.details
      : typeof data.description === 'string'
        ? data.description
        : undefined;

  const targetAuthorNickname =
    typeof data.targetAuthorNickname === 'string' && data.targetAuthorNickname.trim()
      ? data.targetAuthorNickname.trim()
      : typeof data.postAuthorNickname === 'string' && data.postAuthorNickname.trim()
        ? data.postAuthorNickname.trim()
        : undefined;

  const decisionNote =
    typeof data.decisionNote === 'string' && data.decisionNote.trim()
      ? data.decisionNote.trim().slice(0, 300)
      : typeof data.resolutionNote === 'string' && data.resolutionNote.trim()
        ? data.resolutionNote.trim().slice(0, 300)
        : undefined;

  const moderationHistory = parseModerationHistory(data.moderationHistory);

  return {
    id: reportId,
    reason: reasonCode,
    reasonLabel,
    status,
    targetType,
    postId,
    commentId,
    targetId:
      typeof data.targetId === 'string' && data.targetId.trim()
        ? data.targetId.trim()
        : commentId ?? postId,
    commentExcerpt:
      typeof data.commentExcerpt === 'string' && data.commentExcerpt.trim()
        ? data.commentExcerpt.trim().slice(0, 300)
        : undefined,
    postTitle:
      typeof data.postTitle === 'string' && data.postTitle.trim()
        ? data.postTitle.trim().slice(0, 120)
        : undefined,
    targetAuthorId:
      typeof data.targetAuthorId === 'string' && data.targetAuthorId.trim()
        ? data.targetAuthorId.trim()
        : typeof data.authorId === 'string' && data.authorId.trim()
          ? data.authorId.trim()
          : undefined,
    targetAuthorNickname,
    reporterId:
      typeof data.reporterId === 'string' && data.reporterId.trim()
        ? data.reporterId.trim()
        : undefined,
    details: rawDetails ? rawDetails.slice(0, 300) : undefined,
    decisionNote,
    resolutionNote: decisionNote,
    moderationHistory,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

/**
 * Creates a moderation notification doc in /communityNotifications/{notifId}
 * with strictly the 7-8 exact schema fields. Skips cleanly if recipientId is missing,
 * invalid, or equals the acting admin's UID.
 */
export async function createModerationNotification(
  db: FirestoreRestClient,
  params: {
    recipientId: string | undefined | null;
    actorId: string;
    actorNickname?: string;
    postId?: string | null;
    message: string;
  }
): Promise<{ sent: boolean; notifId?: string }> {
  const recipientId = (params.recipientId ?? '').trim();
  if (!recipientId || !ID_PATTERN.test(recipientId) || recipientId === params.actorId) {
    return { sent: false };
  }

  const candidateNick = (params.actorNickname ?? MODERATION_ACTOR_NICKNAME).trim();
  const actorNickname = ACTOR_NICKNAME_PATTERN.test(candidateNick)
    ? candidateNick
    : MODERATION_ACTOR_NICKNAME;

  const message = params.message.trim().slice(0, 200);
  if (!message) {
    return { sent: false };
  }

  const notifId = `mod_${randomUuid().replace(/-/g, '').slice(0, 20)}`;
  const docData: Record<string, unknown> = {
    recipientId,
    actorId: params.actorId,
    actorNickname,
    type: 'MODERATION',
    message,
    read: false,
    createdAt: SERVER_TIMESTAMP,
  };
  if (params.postId && ID_PATTERN.test(params.postId)) {
    docData.postId = params.postId;
  }

  await db.create('communityNotifications', notifId, docData);
  return { sent: true, notifId };
}
