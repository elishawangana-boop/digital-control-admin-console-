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

export interface AdminProfile {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
  permissions: PermissionKey[];
  createdAt?: string | null;
  updatedAt?: string | null;
  createdBy?: string | null;
  lastLoginAt?: string | null;
  verificationSource: 'callable_function' | 'firestore_registry' | 'preview_shell';
}

export interface AdminInvite {
  inviteId: string;
  email: string;
  displayName: string;
  role: 'support';
  permissions: PermissionKey[];
  status: 'pending';
  createdAt: string | null;
}

export type AuthGateStatus =
  | 'loading'
  | 'signed_out'
  | 'verifying'
  | 'authorized'
  | 'unauthorized'
  | 'inactive'
  | 'error'
  | 'preview';

export interface ManagedUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  provider: string;
  status: 'active' | 'suspended' | 'unknown';
  subscriptionTier: string | null;
  createdAt: string | null;
  lastActiveAt: string | null;
  sourceCollection: string;
}

export type SupportStatus = 'open' | 'in_progress' | 'waiting_user' | 'resolved' | 'closed';
export type SupportPriority = 'low' | 'normal' | 'high' | 'urgent';
export type SupportReplyKind = 'TEXT' | 'STRICT_OVERRIDE_ISSUED' | 'STRICT_OVERRIDE_REDEEMED';
export type OverrideStatus = 'ACTIVE' | 'CONSUMED' | 'REVOKED' | 'EXPIRED';

export interface SupportAttachment {
  id: string;
  type: 'IMAGE';
  storageMode: 'FIRESTORE' | 'URL';
  attachmentPath?: string;
  downloadUrl?: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
}

export interface SupportAttachmentPayload {
  attachmentId: string;
  caseId: string;
  type: 'IMAGE';
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  dataUrl: string;
  createdAt: string | null;
}

export interface ActiveOverrideSummary {
  overrideId: string;
  status: OverrideStatus;
  keyHint: string;
  expiresAtMillis: number;
  issuedAtMillis: number;
  consumedAtMillis?: number | null;
  consumedVia?: string | null;
}

export interface SupportReply {
  id: string;
  senderRole: 'admin' | 'user';
  senderName: string;
  senderId?: string;
  body: string;
  kind?: SupportReplyKind;
  attachments?: SupportAttachment[];
  overrideId?: string;
  expiresAtMillis?: number;
  keyHint?: string;
  createdAt: string | null;
}

export interface SupportCase {
  caseId: string;
  userId: string;
  userEmail?: string;
  subject: string;
  description: string;
  status: SupportStatus;
  priority: SupportPriority;
  source?: string;
  assignedToUid?: string;
  assignedToName?: string;
  internalNotes?: string;
  attachments?: SupportAttachment[];
  activeOverrideSummary?: ActiveOverrideSummary | null;
  replies?: SupportReply[];
  lastReplyText?: string;
  lastReplyAt?: string | null;
  lastReplyRole?: 'admin' | 'user';
  readAt?: string | null;
  readByUid?: string;
  readByName?: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export type AssistantTone = 'friendly' | 'professional' | 'concise';

export interface SupportAssistantConfig {
  enabled: boolean;
  tone: AssistantTone;
  knowledgeBase: string;
  escalationRules: string;
  signature: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export type ServiceHealthStatus = 'operational' | 'warning' | 'error' | 'not_configured' | 'unknown';

export interface DiagnosticCheck {
  id: string;
  name: string;
  category: 'firebase' | 'backend' | 'notifications' | 'community' | 'android';
  status: ServiceHealthStatus;
  summary: string;
  detail: string;
  checkedAt: string | null;
}

export interface AuditLogEntry {
  eventId: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: AdminRole | 'system';
  action: string;
  targetResource: string;
  result: 'success' | 'denied' | 'failure';
  metadata?: Record<string, unknown>;
  timestamp: string | null;
}

export interface NotificationRecord {
  notificationId: string;
  title: string;
  body: string;
  source:
    | 'admin_announcement'
    | 'community_post'
    | 'community_announcement'
    | 'community_comment'
    | 'community_like';
  audience?: 'all_users' | 'active_users' | 'specific_user';
  status: 'queued' | 'sent' | 'partial' | 'failed';
  targetCount?: number;
  successCount?: number;
  failureCount?: number;
  deliveryNote?: string;
  createdBy?: string;
  createdAt: string | null;
}

export interface AppConfiguration {
  key: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  minimumAndroidVersion: string;
  latestAndroidVersion: string;
  communityEnabled: boolean;
  supportSubmissionEnabled: boolean;
  announcementsEnabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface FeatureInventoryItem {
  id: string;
  feature: string;
  domain: string;
  executionLayer: 'cloud_backend' | 'local_device' | 'hybrid' | 'awaiting_backend';
  implementationStatus: 'existing_trigger' | 'client_only' | 'proposed_collection' | 'unverified';
  dataSource: string;
  adminCapability: string;
  notes: string;
}

export type CommunityPostStatus = 'ACTIVE' | 'HIDDEN';
export type CommunityReportStatus = 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED' | 'DISMISSED';
export type CommunityReportTargetType = 'POST' | 'COMMENT';

export interface CommunityPoll {
  question: string;
  options: string[];
  voteCounts: number[];
  totalVotes: number;
}

export interface CommunityPost {
  postId: string;
  title: string;
  hasExplicitTitle: boolean;
  body: string;
  tags: string[];
  legacyTopic: string | null;
  status: CommunityPostStatus;
  authorId: string;
  authorNickname: string;
  imageId: string | null;
  imagePath: string | null;
  poll: CommunityPoll | null;
  likeCount: number;
  commentCount: number;
  reportCount: number;
  createdAt: string | null;
  updatedAt: string | null;
  editedAt: string | null;
}

export interface CommunityPostImagePayload {
  postId: string;
  imageId: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  createdAt: string | null;
}

export interface CommunityComment {
  commentId: string;
  postId: string;
  authorId: string;
  authorNickname: string;
  body: string;
  parentCommentId: string | null;
  replyToNickname: string | null;
  reportCount: number;
  createdAt: string | null;
}

export interface ModerationHistoryEntry {
  status: CommunityReportStatus;
  action: string;
  note: string;
  moderatorId: string;
  atMillis: number;
}

export interface CommunityReportSummary {
  id: string;
  reason?: string;
  reasonLabel?: string;
  status?: CommunityReportStatus | string;
  targetType?: CommunityReportTargetType | string;
  postId?: string;
  commentId?: string;
  targetId?: string;
  commentExcerpt?: string;
  postTitle?: string;
  targetAuthorId?: string;
  targetAuthorNickname?: string;
  reporterId?: string;
  details?: string;
  decisionNote?: string;
  moderationAction?: string;
  resolvedBy?: string;
  resolvedAt?: string | null;
  resolutionNote?: string;
  moderationHistory?: ModerationHistoryEntry[];
  createdAt: string | null;
  updatedAt?: string | null;
}

export interface DateRangeOption {
  id: 'today' | '7d' | '30d' | '90d' | 'custom';
  label: string;
}
