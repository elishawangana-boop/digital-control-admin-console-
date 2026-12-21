import type { PermissionKey, SupportPriority, SupportStatus } from '@/src/types/admin';

/**
 * Shared client validation constraints synchronized with firebase-blueprint.json
 * and DRAFT_firestore.rules.
 */
export const VALIDATION_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]{1,128}$/,
  emailPattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  versionPattern: /^[a-zA-Z0-9._-]{0,32}$/,
  displayNameMax: 100,
  emailMax: 254,
  subjectMin: 3,
  subjectMax: 160,
  descriptionMax: 4000,
  notesMax: 4000,
  maintenanceMessageMax: 500,
  versionMax: 32,
  notificationTitleMax: 120,
  notificationBodyMax: 1000,
} as const;

export const SUPPORT_STATUS_VALUES: SupportStatus[] = [
  'open',
  'in_progress',
  'waiting_user',
  'resolved',
  'closed',
];

export const SUPPORT_PRIORITY_VALUES: SupportPriority[] = [
  'low',
  'normal',
  'high',
  'urgent',
];

export const SUPPORT_ASSIGNABLE_PERMISSIONS: PermissionKey[] = [
  'dashboard.view',
  'diagnostics.view',
  'support.manage',
];

export function isValidId(value: string): boolean {
  return VALIDATION_LIMITS.idPattern.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 3 && trimmed.length <= VALIDATION_LIMITS.emailMax && VALIDATION_LIMITS.emailPattern.test(trimmed);
}

export function sanitizeSupportPermissions(input: PermissionKey[]): PermissionKey[] {
  const allowed = new Set<PermissionKey>(SUPPORT_ASSIGNABLE_PERMISSIONS);
  return Array.from(new Set(input.filter((perm) => allowed.has(perm))));
}

export function validateSupportCaseInput(input: {
  userId: string;
  userEmail?: string;
  subject: string;
  description: string;
  priority: SupportPriority;
}): string | null {
  if (!isValidId(input.userId)) {
    return 'User ID must contain only letters, numbers, underscores, or hyphens (max 128 characters).';
  }
  if (input.userEmail && input.userEmail.trim() && !isValidEmail(input.userEmail)) {
    return 'Please enter a valid contact email address.';
  }
  const subject = input.subject.trim();
  if (subject.length < VALIDATION_LIMITS.subjectMin || subject.length > VALIDATION_LIMITS.subjectMax) {
    return `Subject must be between ${VALIDATION_LIMITS.subjectMin} and ${VALIDATION_LIMITS.subjectMax} characters.`;
  }
  const desc = input.description.trim();
  if (desc.length < 1 || desc.length > VALIDATION_LIMITS.descriptionMax) {
    return `Description must be between 1 and ${VALIDATION_LIMITS.descriptionMax} characters.`;
  }
  if (!SUPPORT_PRIORITY_VALUES.includes(input.priority)) {
    return 'Invalid support priority value.';
  }
  return null;
}

export function validateNotificationInput(input: {
  title: string;
  body: string;
  audience: 'all_users' | 'active_users' | 'specific_user';
  targetUserId?: string;
}): string | null {
  const title = input.title.trim();
  if (title.length < 1 || title.length > VALIDATION_LIMITS.notificationTitleMax) {
    return `Title must be between 1 and ${VALIDATION_LIMITS.notificationTitleMax} characters.`;
  }
  const body = input.body.trim();
  if (body.length < 1 || body.length > VALIDATION_LIMITS.notificationBodyMax) {
    return `Message must be between 1 and ${VALIDATION_LIMITS.notificationBodyMax} characters.`;
  }
  if (input.audience === 'specific_user') {
    if (!input.targetUserId || !isValidId(input.targetUserId)) {
      return 'Target user UID must be a valid Firebase UID (letters, numbers, underscores, or hyphens).';
    }
  }
  return null;
}

export function validateRemoteConfigInput(input: {
  maintenanceMessage: string;
  minimumAndroidVersion: string;
  latestAndroidVersion: string;
}): string | null {
  if (input.maintenanceMessage.trim().length > VALIDATION_LIMITS.maintenanceMessageMax) {
    return `Maintenance message cannot exceed ${VALIDATION_LIMITS.maintenanceMessageMax} characters.`;
  }
  const minVer = input.minimumAndroidVersion.trim();
  if (minVer.length > VALIDATION_LIMITS.versionMax || !VALIDATION_LIMITS.versionPattern.test(minVer)) {
    return `Minimum Android version must be at most ${VALIDATION_LIMITS.versionMax} characters using letters, numbers, dots, underscores, or hyphens.`;
  }
  const latestVer = input.latestAndroidVersion.trim();
  if (latestVer.length > VALIDATION_LIMITS.versionMax || !VALIDATION_LIMITS.versionPattern.test(latestVer)) {
    return `Latest Android version must be at most ${VALIDATION_LIMITS.versionMax} characters using letters, numbers, dots, underscores, or hyphens.`;
  }
  return null;
}

export function validateSupportAdminInput(input: {
  email: string;
  displayName: string;
  permissions: PermissionKey[];
}): string | null {
  if (!input.displayName.trim() || input.displayName.trim().length > VALIDATION_LIMITS.displayNameMax) {
    return `Display name must be between 1 and ${VALIDATION_LIMITS.displayNameMax} characters.`;
  }
  if (!isValidEmail(input.email)) {
    return 'Please enter a valid verified Google email address.';
  }
  const filtered = sanitizeSupportPermissions(input.permissions);
  if (filtered.length === 0) {
    return 'Select at least one permitted Support permission.';
  }
  return null;
}
