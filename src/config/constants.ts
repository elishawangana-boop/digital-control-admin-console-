import type { FeatureInventoryItem, PermissionKey, AdminRole } from '@/src/types/admin';

export const APP_IDENTITY = {
  name: 'Digital Control',
  consoleName: 'Digital Control Admin',
  tagline: 'Take Charge. Stay Focused.',
  developer: 'EW Digital Labs',
  developerIdentity: 'Independent Software Developer',
  developerTagline: 'Technology designed to make a difference.',
  androidApplicationId: 'com.aistudio.digitalcontrol.xkqzmp',
  androidNamespace: 'com.example',
  firebaseProjectId: 'gen-lang-client-0268692725',
  firebaseWebAppName: 'Digital Control Admin',
  firestoreDatabaseId: 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98',
  functionsRegion: 'europe-west2',
  functionsRuntime: 'Node.js 22 (Functions v2)',
} as const;

export const PRESERVED_CLOUD_FUNCTIONS = [
  {
    name: 'onCommunityPostCreated',
    trigger: 'Firestore Document Trigger',
    purpose: 'Community post notification dispatch and policy enforcement',
  },
  {
    name: 'onCommunityAnnouncementCreated',
    trigger: 'Firestore Document Trigger',
    purpose: 'Community announcement notification broadcast',
  },
  {
    name: 'onCommunityCommentCreated',
    trigger: 'Firestore Document Trigger',
    purpose: 'Comment reply notification routing',
  },
  {
    name: 'onCommunityLikeCreated',
    trigger: 'Firestore Document Trigger',
    purpose: 'Like engagement notification handling',
  },
] as const;

export const OWNER_PERMISSIONS: PermissionKey[] = [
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

export const DEFAULT_SUPPORT_PERMISSIONS: PermissionKey[] = [
  'dashboard.view',
  'diagnostics.view',
  'support.manage',
];

export const PERMISSION_METADATA: Record<
  PermissionKey,
  { label: string; description: string; ownerOnly: boolean }
> = {
  'dashboard.view': {
    label: 'Dashboard Overview',
    description: 'View service status summary and authorized operational metrics.',
    ownerOnly: false,
  },
  'users.view': {
    label: 'Users Directory',
    description: 'Inspect authorized account metadata without exposing private device habits or PINs.',
    ownerOnly: true,
  },
  'analytics.view': {
    label: 'Service Analytics',
    description: 'Access registration trends, community activity, and engagement reports.',
    ownerOnly: true,
  },
  'diagnostics.view': {
    label: 'System Diagnostics',
    description: 'Inspect Firebase connectivity, database probe status, and backend availability.',
    ownerOnly: false,
  },
  'support.manage': {
    label: 'Support Centre',
    description: 'Triage support cases, assign owners, update statuses, and record internal notes.',
    ownerOnly: false,
  },
  'subscriptions.view': {
    label: 'Subscriptions',
    description: 'Review subscription tiers and billing backend readiness.',
    ownerOnly: true,
  },
  'configuration.manage': {
    label: 'App Configuration',
    description: 'Manage server-controlled remote settings such as maintenance mode.',
    ownerOnly: true,
  },
  'notifications.manage': {
    label: 'Notifications',
    description: 'Inspect notification delivery records and dispatch authorized announcements.',
    ownerOnly: true,
  },
  'administrators.manage': {
    label: 'Administrators',
    description: 'Create, update permissions, deactivate, and revoke Support Administrators.',
    ownerOnly: true,
  },
  'audit.view': {
    label: 'Audit Logs',
    description: 'Inspect immutable append-only records of sensitive administrative actions.',
    ownerOnly: true,
  },
};

export interface NavItemConfig {
  path: string;
  label: string;
  shortLabel: string;
  permission: PermissionKey | 'always';
  group: 'primary' | 'operations' | 'governance';
  ownerOnly?: boolean;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { path: '/', label: 'Overview', shortLabel: 'Overview', permission: 'dashboard.view', group: 'primary' },
  { path: '/users', label: 'Users', shortLabel: 'Users', permission: 'users.view', group: 'primary', ownerOnly: true },
  { path: '/analytics', label: 'Analytics', shortLabel: 'Analytics', permission: 'analytics.view', group: 'primary', ownerOnly: true },
  { path: '/diagnostics', label: 'Diagnostics', shortLabel: 'Diagnostics', permission: 'diagnostics.view', group: 'operations' },
  { path: '/support', label: 'Support Centre', shortLabel: 'Support', permission: 'support.manage', group: 'operations' },
  { path: '/community', label: 'Community', shortLabel: 'Community', permission: 'analytics.view', group: 'operations', ownerOnly: true },
  { path: '/subscriptions', label: 'Subscriptions', shortLabel: 'Billing', permission: 'subscriptions.view', group: 'operations', ownerOnly: true },
  { path: '/configuration', label: 'App Configuration', shortLabel: 'Config', permission: 'configuration.manage', group: 'governance', ownerOnly: true },
  { path: '/notifications', label: 'Notifications', shortLabel: 'Alerts', permission: 'notifications.manage', group: 'governance', ownerOnly: true },
  { path: '/administrators', label: 'Administrators', shortLabel: 'Admins', permission: 'administrators.manage', group: 'governance', ownerOnly: true },
  { path: '/audit-logs', label: 'Audit Logs', shortLabel: 'Audit', permission: 'audit.view', group: 'governance', ownerOnly: true },
  { path: '/settings', label: 'Settings', shortLabel: 'Settings', permission: 'always', group: 'governance' },
];

export const ROLE_LABELS: Record<AdminRole, string> = {
  owner: 'Owner Administrator',
  support: 'Support Administrator',
};

export const FEATURE_INVENTORY: FeatureInventoryItem[] = [
  {
    id: 'community-triggers',
    feature: 'Community Notification Triggers',
    domain: 'Notifications & Community',
    executionLayer: 'cloud_backend',
    implementationStatus: 'existing_trigger',
    dataSource: 'functions/index.js (4 preserved v2 triggers)',
    adminCapability: 'Preserved untouched; inspect status and future delivery records',
    notes: 'onCommunityPostCreated, onCommunityAnnouncementCreated, onCommunityCommentCreated, onCommunityLikeCreated.',
  },
  {
    id: 'admin-registry',
    feature: 'Administrator Registry & RBAC',
    domain: 'Security & Governance',
    executionLayer: 'awaiting_backend',
    implementationStatus: 'proposed_collection',
    dataSource: 'Firestore /admins/{uid} + Cloud Functions v2',
    adminCapability: 'Owner manages Support Admin accounts without granting admin: true claim',
    notes: 'Requires deploying getAdminProfile and admin management callable functions.',
  },
  {
    id: 'audit-logging',
    feature: 'Immutable Audit Logs',
    domain: 'Security & Governance',
    executionLayer: 'awaiting_backend',
    implementationStatus: 'proposed_collection',
    dataSource: 'Firestore /adminAuditLogs/{eventId}',
    adminCapability: 'Owner read-only inspection of privileged operations',
    notes: 'Client writes and deletes are blocked by draft rules; append strictly via backend.',
  },
  {
    id: 'support-cases',
    feature: 'Support Case Management',
    domain: 'Support Centre',
    executionLayer: 'awaiting_backend',
    implementationStatus: 'proposed_collection',
    dataSource: 'Firestore /supportCases/{caseId}',
    adminCapability: 'Triage, assign, change status/priority, add internal notes',
    notes: 'Android in-app submission endpoint not yet inspected in this workspace.',
  },
  {
    id: 'remote-config',
    feature: 'Server-Controlled Configuration',
    domain: 'App Configuration',
    executionLayer: 'awaiting_backend',
    implementationStatus: 'proposed_collection',
    dataSource: 'Firestore /appConfiguration/global',
    adminCapability: 'Maintenance mode, community/announcement toggles, version policy',
    notes: 'Android app must subscribe to this document for changes to take effect on device.',
  },
  {
    id: 'subscriptions',
    feature: 'Subscriptions & Billing',
    domain: 'Monetization',
    executionLayer: 'awaiting_backend',
    implementationStatus: 'unverified',
    dataSource: 'Google Play Billing / backend webhook not yet connected',
    adminCapability: 'Schema and readiness tracker only; no payment records fabricated',
    notes: 'Android source code was not available in this workspace to verify billing implementation.',
  },
  {
    id: 'app-blocking',
    feature: 'App & Website Blocking',
    domain: 'Digital Wellbeing Core',
    executionLayer: 'local_device',
    implementationStatus: 'client_only',
    dataSource: 'On-device Android services only',
    adminCapability: 'Not remotely inspectable or controllable by design',
    notes: 'Console never claims visibility into installed apps, browsing, or local blocking rules.',
  },
  {
    id: 'focus-sessions',
    feature: 'Focus Sessions & Schedules',
    domain: 'Digital Wellbeing Core',
    executionLayer: 'local_device',
    implementationStatus: 'client_only',
    dataSource: 'On-device Android storage unless explicitly synced',
    adminCapability: 'Local-only unless aggregated telemetry sync is added in Android app',
    notes: 'No cloud usage telemetry is assumed or fabricated.',
  },
  {
    id: 'pins-privacy',
    feature: 'User PINs & Private Habits',
    domain: 'Privacy Boundary',
    executionLayer: 'local_device',
    implementationStatus: 'client_only',
    dataSource: 'Excluded from Admin Console',
    adminCapability: 'Explicitly blocked from admin display and logs',
    notes: 'Console enforces strict minimization: never displays PINs, hashes, or private habits.',
  },
];
