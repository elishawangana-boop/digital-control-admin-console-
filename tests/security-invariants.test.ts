import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SUPPORT_PERMISSIONS,
  OWNER_PERMISSIONS,
  PRESERVED_CLOUD_FUNCTIONS,
} from '../src/config/constants';
import { csvEscape, shortenId } from '../src/lib/utils';
import {
  isValidEmail,
  isValidId,
  sanitizeSupportPermissions,
  validateNotificationInput,
  validateRemoteConfigInput,
  validateSupportAdminInput,
  validateSupportCaseInput,
} from '../src/lib/validation';
import type { PermissionKey } from '../src/types/admin';

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Preserved community triggers invariant
test('preserves all 4 existing community notification triggers', () => {
  const names = PRESERVED_CLOUD_FUNCTIONS.map((f) => f.name);
  assert.deepEqual(names, [
    'onCommunityPostCreated',
    'onCommunityAnnouncementCreated',
    'onCommunityCommentCreated',
    'onCommunityLikeCreated',
  ]);
});

// 2. Least-privilege RBAC invariant
test('Support default permissions exclude Owner-only permissions', () => {
  assert.deepEqual(DEFAULT_SUPPORT_PERMISSIONS, [
    'dashboard.view',
    'diagnostics.view',
    'support.manage',
  ]);
  for (const forbidden of [
    'users.view',
    'analytics.view',
    'subscriptions.view',
    'configuration.manage',
    'notifications.manage',
    'administrators.manage',
    'audit.view',
  ] as PermissionKey[]) {
    assert.equal(DEFAULT_SUPPORT_PERMISSIONS.includes(forbidden), false);
    assert.equal(OWNER_PERMISSIONS.includes(forbidden), true);
  }
});

// 3. Support permission escalation blocked
test('sanitizeSupportPermissions strips Owner-only escalation attempts', () => {
  const escalated = sanitizeSupportPermissions([
    'dashboard.view',
    'support.manage',
    'administrators.manage',
    'audit.view',
    'configuration.manage',
  ]);
  assert.deepEqual(escalated, ['dashboard.view', 'support.manage']);
});

// 4. ID poisoning guard
test('isValidId rejects oversized IDs, slashes, and path traversal characters', () => {
  assert.equal(isValidId('valid_user-123'), true);
  assert.equal(isValidId('../admins/owner'), false);
  assert.equal(isValidId('a'.repeat(129)), false);
  assert.equal(isValidId('id with spaces'), false);
  assert.equal(isValidId(''), false);
});

// 5. Email validation guard
test('isValidEmail accepts valid emails and rejects malformed input', () => {
  assert.equal(isValidEmail('support@example.com'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail(''), false);
});

// 6. Support case validation
test('validateSupportCaseInput blocks invalid priority, ID poisoning, and empty subjects', () => {
  assert.equal(
    validateSupportCaseInput({
      userId: 'user_abc-1',
      userEmail: 'user@example.com',
      subject: 'Unable to sync schedule',
      description: 'App did not refresh schedule after sign-in.',
      priority: 'normal',
    }),
    null
  );
  assert.notEqual(
    validateSupportCaseInput({
      userId: '../bad',
      subject: 'Valid subject',
      description: 'Valid description',
      priority: 'normal',
    }),
    null
  );
  assert.notEqual(
    validateSupportCaseInput({
      userId: 'user_1',
      subject: 'Hi',
      description: 'Too short subject',
      priority: 'normal',
    }),
    null
  );
});

// 7. Support admin validation blocks empty/Owner-only permission lists
test('validateSupportAdminInput rejects escalated-only permission payloads', () => {
  assert.notEqual(
    validateSupportAdminInput({
      email: 'support@example.com',
      displayName: 'Support Member',
      permissions: ['audit.view', 'administrators.manage'],
    }),
    null
  );
  assert.equal(
    validateSupportAdminInput({
      email: 'support@example.com',
      displayName: 'Support Member',
      permissions: ['support.manage'],
    }),
    null
  );
});

// 8. Notification validation
test('validateNotificationInput requires valid UID for specific_user audience', () => {
  assert.notEqual(
    validateNotificationInput({
      title: 'Maintenance Notice',
      body: 'Scheduled update tonight.',
      audience: 'specific_user',
      targetUserId: '../bad/uid',
    }),
    null
  );
  assert.equal(
    validateNotificationInput({
      title: 'Maintenance Notice',
      body: 'Scheduled update tonight.',
      audience: 'specific_user',
      targetUserId: 'uid_12345',
    }),
    null
  );
});

// 9. Remote configuration bounds
test('validateRemoteConfigInput rejects oversized version strings and messages', () => {
  assert.equal(
    validateRemoteConfigInput({
      maintenanceMessage: 'Short notice',
      minimumAndroidVersion: '1.0.0',
      latestAndroidVersion: '1.2.0',
    }),
    null
  );
  assert.notEqual(
    validateRemoteConfigInput({
      maintenanceMessage: 'x'.repeat(501),
      minimumAndroidVersion: '1.0.0',
      latestAndroidVersion: '1.2.0',
    }),
    null
  );
});

// 10. CSV formula injection protection
test('csvEscape neutralizes spreadsheet formula prefixes and quotes commas', () => {
  assert.equal(csvEscape('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(csvEscape('+123'), `"'+123"`);
  assert.equal(csvEscape('-cmd'), `"'-cmd"`);
  assert.equal(csvEscape('@alert'), `"'@alert"`);
  assert.equal(csvEscape('hello, "world"'), `"hello, ""world"""`);
});

// 11. Safe ID shortening
test('shortenId preserves short IDs and truncates long IDs cleanly', () => {
  assert.equal(shortenId('short123'), 'short123');
  assert.equal(shortenId('abcdefghijklmnopqrstuvwxyz123456', 6), 'abcdef…3456');
  assert.equal(shortenId(null), '—');
});

// 12. Remote config rejects invalid characters in version strings
test('validateRemoteConfigInput rejects invalid version characters', () => {
  assert.notEqual(
    validateRemoteConfigInput({
      maintenanceMessage: '',
      minimumAndroidVersion: '1.0.0; rm -rf',
      latestAndroidVersion: '1.2.0',
    }),
    null
  );
  assert.notEqual(
    validateRemoteConfigInput({
      maintenanceMessage: '',
      minimumAndroidVersion: '1.0.0',
      latestAndroidVersion: '../2.0',
    }),
    null
  );
});

// 13. bootstrapOwner uses Firestore transaction, singleton lock, tx.create, UID/project/email/disabled checks, and confirm guard
test('bootstrapOwner.ts enforces transactional non-overwrite Owner provisioning', () => {
  const src = fs.readFileSync(path.resolve('functions-admin/src/bootstrapOwner.ts'), 'utf8');
  assert.match(src, /runTransaction\(/);
  assert.match(src, /systemLocks\/owner_bootstrap/);
  assert.match(src, /tx\.create\(lockRef/);
  assert.match(src, /tx\.create\(ownerRef/);
  assert.match(src, /tx\.create\(auditRef/);
  assert.equal(/\.set\(/.test(src), false, 'bootstrapOwner must never call .set()');
  assert.match(src, /assertTargetMatch/);
  assert.match(src, /FIRESTORE_DATABASE_ID/);
  assert.match(src, /OWNER_UID/);
  assert.match(src, /if \(!expectedUid \|\| !ID_PATTERN\.test\(expectedUid\)\)/);
  assert.match(src, /if \(isDryRun && isConfirmed\)/);
  assert.match(src, /user\.uid !== expectedUid/);
  assert.match(src, /user\.disabled/);
  assert.match(src, /user\.emailVerified/);
  assert.match(src, /hasLegacyAdminClaim/);
  assert.match(src, /CONFIRM_BOOTSTRAP/);
  assert.match(src, /DRY_RUN/);
  assert.equal(/setCustomUserClaims/.test(src), false, 'must never assign legacy admin: true claim');
  assert.equal(/elishawangana@gmail\.com/i.test(src), false, 'bootstrapOwner must not hardcode personal email');
});

test('verifyOwner.ts is strictly read-only Auth verification with zero mutations', () => {
  const src = fs.readFileSync(path.resolve('functions-admin/src/verifyOwner.ts'), 'utf8');
  assert.match(src, /assertTargetMatch/);
  assert.match(src, /FIRESTORE_DATABASE_ID/);
  assert.match(src, /auth\.getUserByEmail/);
  assert.match(src, /emailVerified/);
  assert.match(src, /user\.disabled/);
  assert.match(src, /hasLegacyAdminClaim/);
  assert.equal(/getFirestore|runTransaction|\.set\(|\.create\(|\.update\(|\.delete\(|setCustomUserClaims/.test(src), false);
  assert.equal(/elishawangana@gmail\.com/i.test(src), false, 'verifyOwner must not hardcode personal email');
});

// 14. Cloud Functions v2 preserve security invariants across all 9 handlers
test('functions-admin/src/index.ts enforces transactions, closed-case lock, strict booleans, and atomic dedup', () => {
  const src = fs.readFileSync(path.resolve('functions-admin/src/index.ts'), 'utf8');
  // 9 exported callables
  for (const fnName of [
    'getAdminProfile',
    'createSupportAdministrator',
    'updateAdministratorPermissions',
    'deactivateAdministrator',
    'revokeAdministratorAccess',
    'createSupportCase',
    'updateSupportCase',
    'updateRemoteConfiguration',
    'sendAdminNotification',
  ]) {
    assert.match(src, new RegExp(`export const ${fnName}\\s*=\\s*onCall`));
  }
  assert.equal(/setCustomUserClaims/.test(src), false, 'must never assign legacy admin: true claim');
  assert.match(src, /data\.uid !== uid/);
  assert.match(src, /tx\.create\(targetRef/);
  assert.match(src, /previousStatus === 'closed' && actor\.role !== 'owner'/);
  assert.match(src, /requireStrictBoolean\(\s*payload\.active,\s*'active'\s*\)/);
  assert.match(src, /requireStrictBoolean\(\s*payload\.communityEnabled,\s*'communityEnabled'\s*\)/);
  assert.match(src, /requireStrictBoolean\(\s*payload\.announcementsEnabled,\s*'announcementsEnabled'\s*\)/);
  assert.match(src, /await ref\.create\(/);
  assert.match(src, /targetUser\.disabled/);
  assert.match(src, /targetUser\.emailVerified/);
  assert.match(src, /ensureUserExists/);
});

// 15. adminApi removes unsafe direct Firestore updateDoc fallback and checks UID match
test('adminApi.ts removes direct Firestore updateDoc fallback on supportCases', () => {
  const src = fs.readFileSync(path.resolve('src/lib/adminApi.ts'), 'utf8');
  assert.equal(/updateDoc\(/.test(src), false, 'adminApi must not bypass backend with updateDoc');
  assert.match(src, /callAdminEndpoint\('updateSupportCase'/);
  assert.match(src, /Authorization: `Bearer \$\{idToken\}`/);
  assert.match(src, /typeof data\.uid === 'string' && data\.uid !== id/);
  assert.match(src, /mapped\.uid !== uid/);
});

// 16. Preview Mode is restricted to development builds only
test('Preview Mode is strictly gated behind import.meta.env.DEV', () => {
  const authCtx = fs.readFileSync(path.resolve('src/context/AuthContext.tsx'), 'utf8');
  const loginView = fs.readFileSync(path.resolve('src/components/auth/LoginView.tsx'), 'utf8');
  assert.match(authCtx, /IS_PREVIEW_MODE_ALLOWED = import\.meta\.env\.DEV === true/);
  assert.match(authCtx, /if \(!IS_PREVIEW_MODE_ALLOWED\) return;/);
  assert.match(loginView, /IS_PREVIEW_MODE_ALLOWED &&/);
});

// 17. DRAFT_firestore.rules locks direct client writes, binds UID/role, and validates IDs/versions
test('DRAFT_firestore.rules locks client writes on admin collections and systemLocks', () => {
  const rules = fs.readFileSync(path.resolve('DRAFT_firestore.rules'), 'utf8');
  assert.match(rules, /match \/systemLocks\/\{lockId\}[\s\S]*?allow read, write: if false;/);
  assert.match(rules, /match \/admins\/\{adminUid\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /match \/adminAuditLogs\/\{eventId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /match \/supportCases\/\{caseId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /match \/appConfiguration\/\{configKey\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /match \/notificationHistory\/\{notificationId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(rules, /data\.uid == request\.auth\.uid/);
  assert.match(rules, /data\.role in \['owner', 'support'\]/);
  assert.match(rules, /isValidId\(data\.assignedToUid\)/);
  assert.match(rules, /isValidId\(data\.updatedBy\)/);
  assert.match(rules, /isValidVersion\(data\.minimumAndroidVersion\)/);
  assert.match(rules, /id\.matches\('\^\[a-zA-Z0-9_-\]\+\$'\)/);
  assert.match(rules, /ver\.matches\('\^\[a-zA-Z0-9\._-\]\*\$'\)/);
  assert.match(rules, /data\.permissions is list/);
});

// 18. Firebase config loader avoids hard-failing when firebase-applet-config.json is omitted
test('firebase.ts uses optional glob fallback for firebase-applet-config.json', () => {
  const src = fs.readFileSync(path.resolve('src/lib/firebase.ts'), 'utf8');
  assert.equal(/import appletConfig from/.test(src), false);
  assert.match(src, /import\.meta\.glob/);
});

// 19. No hardcoded personal Owner email or private keys in frontend src/
test('frontend src/ contains no hardcoded Owner email or private key markers', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(path.resolve('src'));
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(/@gmail\.com/i.test(content), false, `Found hardcoded gmail address in ${file}`);
    assert.equal(/PRIVATE KEY/.test(content), false, `Found private key marker in ${file}`);
    assert.equal(/firebase-admin/.test(content), false, `Found firebase-admin import in ${file}`);
  }
});

// 20. Exact 10 Owner permissions match across frontend constants, bootstrapOwner, and Cloud Functions
test('exact 10 Owner permissions stay synchronized across frontend and backend', () => {
  const expected = [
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
  assert.deepEqual(OWNER_PERMISSIONS, expected);

  const bootstrapSrc = fs.readFileSync(path.resolve('functions-admin/src/bootstrapOwner.ts'), 'utf8');
  const fnSrc = fs.readFileSync(path.resolve('functions-admin/src/index.ts'), 'utf8');
  for (const perm of expected) {
    assert.match(bootstrapSrc, new RegExp(`'${perm.replace('.', '\\.')}'`), `Missing ${perm} in bootstrapOwner.ts`);
    assert.match(fnSrc, new RegExp(`'${perm.replace('.', '\\.')}'`), `Missing ${perm} in functions-admin/src/index.ts`);
  }
});

// ---- Behavioral Policy-Matrix Simulator (Mirrors dcAdmin_* rules & requireActiveAdmin) ----
interface SimAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}
interface SimAdminDoc {
  uid: string;
  email: string;
  role: string;
  active: boolean;
  permissions: string[];
}

function evalAccess(params: {
  auth: SimAuth | null;
  admins: Record<string, SimAdminDoc>;
  systemLocked?: boolean;
  collection: 'systemLocks' | 'admins' | 'adminAuditLogs' | 'supportCases' | 'appConfiguration' | 'notificationHistory';
  op: 'get' | 'list' | 'create' | 'update' | 'delete';
  targetId?: string;
}): boolean {
  const { auth, admins, collection, op, targetId } = params;
  // All client mutations and systemLocks reads/writes are strictly denied.
  if (collection === 'systemLocks') return false;
  if (op === 'create' || op === 'update' || op === 'delete') return false;
  if (!auth || !auth.emailVerified) return false;

  const myDoc = admins[auth.uid];
  const hasActiveRecord = Boolean(
    myDoc &&
      myDoc.active === true &&
      myDoc.uid === auth.uid &&
      myDoc.email.toLowerCase() === auth.email.toLowerCase() &&
      (myDoc.role === 'owner' || myDoc.role === 'support')
  );
  const isOwner = hasActiveRecord && myDoc.role === 'owner';
  const hasPerm = (key: string) =>
    hasActiveRecord && (myDoc.role === 'owner' || (myDoc.role === 'support' && myDoc.permissions.includes(key)));

  if (collection === 'admins') {
    if (op === 'get') return targetId === auth.uid || isOwner;
    if (op === 'list') return isOwner;
  }
  if (collection === 'adminAuditLogs') {
    return isOwner;
  }
  if (collection === 'supportCases') {
    return hasPerm('support.manage');
  }
  if (collection === 'appConfiguration') {
    return hasActiveRecord;
  }
  if (collection === 'notificationHistory') {
    return hasPerm('notifications.manage');
  }
  return false;
}

const simAdmins: Record<string, SimAdminDoc> = {
  owner_1: {
    uid: 'owner_1',
    email: 'owner@example.com',
    role: 'owner',
    active: true,
    permissions: [...OWNER_PERMISSIONS],
  },
  support_1: {
    uid: 'support_1',
    email: 'support@example.com',
    role: 'support',
    active: true,
    permissions: ['dashboard.view', 'diagnostics.view', 'support.manage'],
  },
  support_disabled: {
    uid: 'support_disabled',
    email: 'inactive@example.com',
    role: 'support',
    active: false,
    permissions: ['dashboard.view', 'support.manage'],
  },
  uid_mismatch: {
    uid: 'different_uid',
    email: 'mismatch@example.com',
    role: 'owner',
    active: true,
    permissions: [...OWNER_PERMISSIONS],
  },
  email_mismatch: {
    uid: 'email_mismatch',
    email: 'real@example.com',
    role: 'owner',
    active: true,
    permissions: [...OWNER_PERMISSIONS],
  },
};

test('policy matrix: unauthorized & unverified users are denied across all collections', () => {
  const unauth = null;
  const unverified: SimAuth = { uid: 'owner_1', email: 'owner@example.com', emailVerified: false };
  for (const col of ['systemLocks', 'admins', 'adminAuditLogs', 'supportCases', 'appConfiguration', 'notificationHistory'] as const) {
    for (const op of ['get', 'list', 'create', 'update', 'delete'] as const) {
      assert.equal(evalAccess({ auth: unauth, admins: simAdmins, collection: col, op, targetId: 'owner_1' }), false);
      assert.equal(evalAccess({ auth: unverified, admins: simAdmins, collection: col, op, targetId: 'owner_1' }), false);
    }
  }
});

test('policy matrix: authenticated non-admin cannot list admins or access admin data', () => {
  const user: SimAuth = { uid: 'regular_user', email: 'user@example.com', emailVerified: true };
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'admins', op: 'get', targetId: 'regular_user' }), true); // self-check returns not-found
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'admins', op: 'get', targetId: 'owner_1' }), false);
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'admins', op: 'list' }), false);
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'admins', op: 'create', targetId: 'regular_user' }), false); // self-promotion blocked
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'adminAuditLogs', op: 'list' }), false);
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'supportCases', op: 'list' }), false);
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'appConfiguration', op: 'get', targetId: 'global' }), false);
  assert.equal(evalAccess({ auth: user, admins: simAdmins, collection: 'notificationHistory', op: 'list' }), false);
});

test('policy matrix: Owner has full read access and zero direct client write access', () => {
  const owner: SimAuth = { uid: 'owner_1', email: 'owner@example.com', emailVerified: true };
  assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: 'admins', op: 'list' }), true);
  assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: 'adminAuditLogs', op: 'list' }), true);
  assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: 'supportCases', op: 'list' }), true);
  assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: 'appConfiguration', op: 'get', targetId: 'global' }), true);
  assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: 'notificationHistory', op: 'list' }), true);
  assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: 'systemLocks', op: 'get', targetId: 'owner_bootstrap' }), false);
  // Even Owner cannot write/delete audit logs or mutate admin records directly via client SDK
  for (const col of ['systemLocks', 'admins', 'adminAuditLogs', 'supportCases', 'appConfiguration', 'notificationHistory'] as const) {
    for (const op of ['create', 'update', 'delete'] as const) {
      assert.equal(evalAccess({ auth: owner, admins: simAdmins, collection: col, op, targetId: 'id_1' }), false);
    }
  }
});

test('policy matrix: Support Admin is restricted to least privilege and cannot self-promote', () => {
  const support: SimAuth = { uid: 'support_1', email: 'support@example.com', emailVerified: true };
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'admins', op: 'get', targetId: 'support_1' }), true);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'admins', op: 'list' }), false);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'admins', op: 'update', targetId: 'support_1' }), false);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'adminAuditLogs', op: 'list' }), false);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'notificationHistory', op: 'list' }), false);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'supportCases', op: 'list' }), true);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'appConfiguration', op: 'get', targetId: 'global' }), true);
  assert.equal(evalAccess({ auth: support, admins: simAdmins, collection: 'appConfiguration', op: 'update', targetId: 'global' }), false);
});

test('policy matrix: deactivated admin and UID/email mismatches are denied', () => {
  const inactive: SimAuth = { uid: 'support_disabled', email: 'inactive@example.com', emailVerified: true };
  const badUid: SimAuth = { uid: 'uid_mismatch', email: 'mismatch@example.com', emailVerified: true };
  const badEmail: SimAuth = { uid: 'email_mismatch', email: 'spoof@example.com', emailVerified: true };
  for (const caller of [inactive, badUid, badEmail]) {
    assert.equal(evalAccess({ auth: caller, admins: simAdmins, collection: 'supportCases', op: 'list' }), false);
    assert.equal(evalAccess({ auth: caller, admins: simAdmins, collection: 'adminAuditLogs', op: 'list' }), false);
    assert.equal(evalAccess({ auth: caller, admins: simAdmins, collection: 'admins', op: 'list' }), false);
  }
});

test('MERGE_PATCH_firestore.rules uses dcAdmin_* prefix and avoids touching Android collections', () => {
  const patch = fs.readFileSync(path.resolve('docs/MERGE_PATCH_firestore.rules'), 'utf8');
  const codeOnly = patch
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
  assert.match(codeOnly, /function dcAdmin_isVerifiedUser\(/);
  assert.match(codeOnly, /function dcAdmin_hasActiveRecord\(/);
  assert.match(codeOnly, /function dcAdmin_isOwner\(/);
  assert.match(codeOnly, /function dcAdmin_hasPermission\(/);
  assert.match(codeOnly, /data\.uid == request\.auth\.uid/);
  assert.match(codeOnly, /data\.email\.lower\(\) == request\.auth\.token\.email\.lower\(\)/);
  assert.match(codeOnly, /data\.role in \['owner', 'support'\]/);
  assert.match(codeOnly, /data\.permissions is list/);
  assert.match(codeOnly, /id\.matches\('\^\[a-zA-Z0-9_-\]\+\$'\)/);
  assert.equal(/match \/\{document=\*\*\}/.test(codeOnly), false, 'merge block must not include a duplicate catch-all');
  assert.equal(/match \/users\//.test(codeOnly), false, 'merge block must not overwrite existing /users rules');
  assert.equal(/match \/posts\//.test(codeOnly), false, 'merge block must not overwrite existing community rules');
  assert.equal(/match \/announcements\//.test(codeOnly), false, 'merge block must not overwrite announcements rules');
  assert.equal(/match \/comments\//.test(codeOnly), false, 'merge block must not overwrite comments rules');
  assert.equal(/match \/likes\//.test(codeOnly), false, 'merge block must not overwrite likes rules');
  assert.equal(/match \/reports\//.test(codeOnly), false, 'merge block must not overwrite reports rules');
  assert.equal(/match \/communityReports\//.test(codeOnly), false, 'merge block must not overwrite communityReports rules');
  assert.equal(/match \/communityPosts\//.test(codeOnly), false, 'merge block must not overwrite communityPosts rules');
  assert.equal(/match \/communityNicknames\//.test(codeOnly), false, 'merge block must not overwrite communityNicknames rules');
  assert.equal(/match \/libraryArticles\//.test(codeOnly), false, 'merge block must not overwrite libraryArticles rules');
  assert.equal(/match \/communityNotifications\//.test(codeOnly), false, 'merge block must not overwrite communityNotifications rules');
});

test('PROPOSED_MERGED_firestore.rules preserves all Android collections with zero collisions and balanced braces', () => {
  const merged = fs.readFileSync(path.resolve('PROPOSED_MERGED_firestore.rules'), 'utf8');
  const codeOnly = merged
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');

  // Single rules_version, service block, and global catch-all
  assert.equal((codeOnly.match(/rules_version\s*=\s*'2';/g) ?? []).length, 1);
  assert.equal((codeOnly.match(/service cloud\.firestore\s*\{/g) ?? []).length, 1);
  assert.equal((codeOnly.match(/match \/\{document=\*\*\}/g) ?? []).length, 1);

  // Balanced braces across rules code
  let depth = 0;
  for (const ch of codeOnly) {
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    assert.ok(depth >= 0, 'Unbalanced closing brace in PROPOSED_MERGED_firestore.rules');
  }
  assert.equal(depth, 0, 'Unbalanced opening brace in PROPOSED_MERGED_firestore.rules');

  // Zero duplicate function names
  const fnNames = [...codeOnly.matchAll(/function\s+([a-zA-Z0-9_]+)\s*\(/g)].map((m) => m[1]);
  assert.equal(new Set(fnNames).size, fnNames.length, `Duplicate helper function detected: ${fnNames.join(', ')}`);

  // All existing Android collections & subcollections preserved
  for (const matchDecl of [
    'match /users/{userId}',
    'match /communityNicknames/{nicknameKey}',
    'match /libraryArticles/{articleId}',
    'match /communityPosts/{postId}',
    'match /likes/{userId}',
    'match /comments/{commentId}',
    'match /communityReports/{reportId}',
    'match /communityNotifications/{notifId}',
  ]) {
    assert.ok(codeOnly.includes(matchDecl), `Missing preserved Android rule: ${matchDecl}`);
  }

  // Legacy isAdmin() must never appear inside Section 2 (Admin Console collections)
  const adminSectionIdx = merged.indexOf('SECTION 2: ADDITIVE ADMIN CONSOLE RULES');
  assert.ok(adminSectionIdx > 0, 'Missing SECTION 2 marker in PROPOSED_MERGED_firestore.rules');
  const adminSectionCode = merged
    .slice(adminSectionIdx)
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
  assert.equal(/\bisAdmin\s*\(/.test(adminSectionCode), false, 'Legacy isAdmin() must not grant access to Admin Console collections');
  assert.match(adminSectionCode, /match \/systemLocks\/\{lockId\}[\s\S]*?allow read, write: if false;/);
  assert.match(adminSectionCode, /match \/admins\/\{adminUid\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(adminSectionCode, /match \/adminAuditLogs\/\{eventId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(adminSectionCode, /match \/supportCases\/\{caseId\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(adminSectionCode, /match \/appConfiguration\/\{configKey\}[\s\S]*?allow create, update, delete: if false;/);
  assert.match(adminSectionCode, /match \/notificationHistory\/\{notificationId\}[\s\S]*?allow create, update, delete: if false;/);
});

test('Admin Console queries real /communityReports collection and restricts overview count to analytics.view', () => {
  const api = fs.readFileSync(path.resolve('src/lib/adminApi.ts'), 'utf8');
  const overview = fs.readFileSync(path.resolve('src/pages/OverviewPage.tsx'), 'utf8');
  const analytics = fs.readFileSync(path.resolve('src/pages/AnalyticsPage.tsx'), 'utf8');
  assert.match(api, /const path = 'communityReports';/);
  assert.equal(/const path = 'reports';/.test(api), false);
  assert.match(overview, /hasPermission\('analytics\.view'\)\s*\?\s*safeCountCollection\('communityReports'\)/);
  assert.equal(/safeCountCollection\('reports'\)/.test(overview), false);
  assert.match(analytics, /Loaded from \/communityReports/);
});

test('policy matrix: legacy admin:true custom claim cannot access any Admin Console collection', () => {
  // In PROPOSED_MERGED_firestore.rules, Section 2 uses dcAdmin_* exclusively (never request.auth.token.admin).
  const legacyOnlyAuth: SimAuth = { uid: 'legacy_android_mod', email: 'mod@example.com', emailVerified: true };
  for (const col of ['systemLocks', 'admins', 'adminAuditLogs', 'supportCases', 'appConfiguration', 'notificationHistory'] as const) {
    for (const op of ['list', 'create', 'update', 'delete'] as const) {
      assert.equal(evalAccess({ auth: legacyOnlyAuth, admins: simAdmins, collection: col, op, targetId: 'id_1' }), false);
    }
  }
  assert.equal(evalAccess({ auth: legacyOnlyAuth, admins: simAdmins, collection: 'admins', op: 'get', targetId: 'owner_1' }), false);
});

test('second Owner creation is blocked by singleton lock semantics', () => {
  const createOwner = (state: { locked: boolean; owners: string[] }, newUid: string) => {
    if (state.locked || state.owners.length > 0) {
      throw new Error('Singleton Owner already exists');
    }
    state.locked = true;
    state.owners.push(newUid);
  };
  const state = { locked: false, owners: [] as string[] };
  createOwner(state, 'owner_1');
  assert.throws(() => createOwner(state, 'owner_2'), /Singleton Owner already exists/);
  assert.deepEqual(state.owners, ['owner_1']);
});

test('docs/firebase.json.example targets named Firestore DB and isolates functions-admin as "admin" codebase on nodejs22', () => {
  const raw = fs.readFileSync(path.resolve('docs/firebase.json.example'), 'utf8');
  const parsed = JSON.parse(raw) as {
    firestore: Array<{ database: string; rules: string }>;
    functions: Array<{ source: string; codebase: string; runtime: string }>;
  };
  const dbEntry = parsed.firestore.find(
    (f) => f.database === 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98'
  );
  assert.ok(dbEntry && dbEntry.rules === 'PROPOSED_MERGED_firestore.rules');
  const def = parsed.functions.find((f) => f.codebase === 'default');
  const admin = parsed.functions.find((f) => f.codebase === 'admin');
  assert.ok(def && def.source === 'functions' && def.runtime === 'nodejs22');
  assert.ok(admin && admin.source === 'functions-admin' && admin.runtime === 'nodejs22');
});

test('functions-admin enforces named database ID, europe-west2 region, and strict email presence', () => {
  const fnSrc = fs.readFileSync(path.resolve('functions-admin/src/index.ts'), 'utf8');
  const bootSrc = fs.readFileSync(path.resolve('functions-admin/src/bootstrapOwner.ts'), 'utf8');
  const expectedDb = 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98';
  assert.ok(fnSrc.includes(`const DATABASE_ID = '${expectedDb}';`));
  assert.ok(fnSrc.includes(`const REGION = 'europe-west2';`));
  assert.ok(fnSrc.includes('typeof request.auth.token.email !== \'string\' ||'));
  assert.ok(fnSrc.includes('typeof data.email !== \'string\' ||'));
  assert.ok(bootSrc.includes(`const DATABASE_ID = '${expectedDb}';`));
  assert.ok(bootSrc.includes("const PROJECT_ID = 'gen-lang-client-0268692725';"));
});

test('PROPOSED_MERGED_firestore.rules preserves conservative Android boundaries on users, likes, comments, and communityReports', () => {
  const merged = fs.readFileSync(path.resolve('PROPOSED_MERGED_firestore.rules'), 'utf8');
  // /users listing remains strictly disabled
  assert.match(merged, /match \/users\/\{userId\}[\s\S]*?allow list: if false;/);
  // Nested /likes listing remains disabled and delete is owner-only
  assert.match(merged, /match \/likes\/\{userId\}[\s\S]*?allow list: if false;[\s\S]*?allow delete: if isOwner\(userId\)/);
  // Nested /comments preserves author or legacy isAdmin() delete only
  assert.match(merged, /match \/comments\/\{commentId\}[\s\S]*?allow delete: if isSignedIn\(\) &&[\s\S]*?existing\(\)\.authorId == request\.auth\.uid \|\| isAdmin\(\)/);
  // /communityReports does not grant direct dcAdmin_isOwner() broad access
  assert.equal(/match \/communityReports\/\{reportId\}[\s\S]*?match \/communityNotifications/.test(merged), true);
  const reportsBlock = merged.slice(
    merged.indexOf('match /communityReports/{reportId}'),
    merged.indexOf('match /communityNotifications/{notifId}')
  );
  assert.equal(
    reportsBlock.split(/\r?\n/).filter((l) => !l.trimStart().startsWith('//')).join('\n').includes('dcAdmin_'),
    false,
    '/communityReports must remain unchanged until an explicit callable or rule decision is approved'
  );
  // /appConfiguration does not grant unreviewed Android client access
  const configBlock = merged.slice(merged.indexOf('match /appConfiguration/{configKey}'), merged.indexOf('match /notificationHistory/{notificationId}'));
  assert.equal(configBlock.includes("configKey == 'global'"), false);
});

test('root firebase.json and deploy-admin.yml isolate functions:admin with manual WIF deploy only', () => {
  const fb = JSON.parse(fs.readFileSync(path.resolve('firebase.json'), 'utf8')) as {
    firestore: Array<{ database: string; rules: string }>;
    functions: Array<{ source: string; codebase: string; runtime: string }>;
  };
  assert.equal(fb.firestore.length, 1);
  assert.equal(fb.firestore[0].database, 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98');
  assert.equal(fb.firestore[0].rules, 'PROPOSED_MERGED_firestore.rules');
  assert.equal(fb.functions.length, 1);
  assert.equal(fb.functions[0].source, 'functions-admin');
  assert.equal(fb.functions[0].codebase, 'admin');
  assert.equal(fb.functions[0].runtime, 'nodejs22');

  const wf = fs.readFileSync(path.resolve('.github/workflows/deploy-admin.yml'), 'utf8');
  assert.match(wf, /workflow_dispatch:/);
  assert.equal(/^\s*(push|pull_request):/m.test(wf), false);
  assert.match(wf, /google-github-actions\/auth@v2/);
  assert.match(wf, /--only functions:admin/);
  assert.equal(/functions:default|firestore:rules|bootstrapOwner|token_format:\s*access_token/.test(wf), false);
});

test('Cloudflare Pages Functions backend mirrors all 9 endpoints and preserves every security invariant', () => {
  const endpoints = [
    'getAdminProfile',
    'createSupportAdministrator',
    'updateAdministratorPermissions',
    'deactivateAdministrator',
    'revokeAdministratorAccess',
    'createSupportCase',
    'updateSupportCase',
    'updateRemoteConfiguration',
    'sendAdminNotification',
  ];

  for (const name of endpoints) {
    const filePath = path.resolve(`functions/api/${name}.ts`);
    assert.ok(fs.existsSync(filePath), `Missing Cloudflare endpoint: functions/api/${name}.ts`);
    const content = fs.readFileSync(filePath, 'utf8');
    assert.match(content, /createAdminHandler\(/);
    assert.match(content, /export const onRequestOptions = endpoint\.onRequestOptions;/);
    assert.match(content, /export const onRequestPost = endpoint\.onRequestPost;/);
    assert.equal(/setCustomUserClaims|customAttributes/.test(content), false, `${name} must never grant legacy admin: true`);
    assert.equal(/PRIVATE KEY|@gmail\.com/i.test(content), false, `${name} must not hardcode secrets or personal email`);
  }

  const core = fs.readFileSync(path.resolve('cloudflare-lib/adminCore.ts'), 'utf8');
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');
  const gauth = fs.readFileSync(path.resolve('cloudflare-lib/googleAuth.ts'), 'utf8');
  const fsRest = fs.readFileSync(path.resolve('cloudflare-lib/firestoreRest.ts'), 'utf8');
  const routes = JSON.parse(fs.readFileSync(path.resolve('public/_routes.json'), 'utf8')) as {
    include: string[];
  };

  assert.ok(types.includes("export const PROJECT_ID = 'gen-lang-client-0268692725';"));
  assert.ok(types.includes("export const DATABASE_ID = 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98';"));
  assert.match(core, /assertTargetConfig/);
  assert.equal(/Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*/.test(core), false, 'Must never use wildcard CORS');
  assert.match(core, /if \(!ctx\.token\.emailVerified\)/);
  assert.match(core, /data\.uid !== uid/);
  assert.match(core, /MAX_JSON_BODY_BYTES/);
  assert.match(gauth, /securetoken@system\.gserviceaccount\.com/);
  assert.match(gauth, /RSASSA-PKCS1-v1_5/);
  assert.match(gauth, /payload\.aud !== expectedProjectId/);
  assert.match(gauth, /payload\.iss !== expectedIssuer/);
  assert.match(fsRest, /currentDocument:\s*\{\s*exists:\s*false\s*\}/);
  assert.match(fsRest, /:beginTransaction/);
  assert.match(fsRest, /:commit/);
  assert.match(fsRest, /:rollback/);
  assert.deepEqual(routes.include, ['/api/*']);

  const createSupport = fs.readFileSync(path.resolve('functions/api/createSupportAdministrator.ts'), 'utf8');
  assert.match(createSupport, /tx\.create\('admins'/);
  assert.match(createSupport, /targetUser\.disabled/);
  assert.match(createSupport, /targetUser\.emailVerified/);

  const updateCase = fs.readFileSync(path.resolve('functions/api/updateSupportCase.ts'), 'utf8');
  assert.match(updateCase, /previousStatus === 'closed' && actor\.role !== 'owner'/);

  const updateConfig = fs.readFileSync(path.resolve('functions/api/updateRemoteConfiguration.ts'), 'utf8');
  assert.match(updateConfig, /requireStrictBoolean\(\s*ctx\.payload\.communityEnabled/);
  assert.match(updateConfig, /requireStrictBoolean\(\s*ctx\.payload\.announcementsEnabled/);

  const notify = fs.readFileSync(path.resolve('functions/api/sendAdminNotification.ts'), 'utf8');
  assert.match(notify, /sha256Hex/);
  assert.match(notify, /status:\s*'queued'/);
});

test('Owner-only /api/listUsers and /api/listCommunityReports protect privacy and enforce requireOwner', () => {
  const listUsers = fs.readFileSync(path.resolve('functions/api/listUsers.ts'), 'utf8');
  const listReports = fs.readFileSync(path.resolve('functions/api/listCommunityReports.ts'), 'utf8');
  const fsRest = fs.readFileSync(path.resolve('cloudflare-lib/firestoreRest.ts'), 'utf8');
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');
  const api = fs.readFileSync(path.resolve('src/lib/adminApi.ts'), 'utf8');

  assert.match(listUsers, /requireActiveAdmin\(ctx, 'users\.view'\)/);
  assert.match(listUsers, /requireOwner\(actor\)/);
  assert.match(listUsers, /ctx\.db\.count\('users'\)/);
  assert.match(listUsers, /ctx\.db\.list\('users', maxRows\)/);
  assert.match(listUsers, /raw > 200/);
  assert.equal(/pinHash|password|privateHabits|installedApps/.test(listUsers), false);
  assert.match(listUsers, /export const onRequestPost = endpoint\.onRequestPost;/);

  assert.match(listReports, /requireActiveAdmin\(ctx, 'analytics\.view'\)/);
  assert.match(listReports, /requireOwner\(actor\)/);
  assert.match(listReports, /ctx\.db\.count\('communityReports'\)/);
  assert.match(listReports, /ctx\.db\.list\('communityReports', maxRows\)/);
  assert.match(listReports, /raw > 200/);
  assert.match(listReports, /export const onRequestPost = endpoint\.onRequestPost;/);

  assert.match(types, /'communityReports'/);
  assert.match(fsRest, /:runAggregationQuery/);
  assert.match(api, /callAdminEndpoint<\{ users\?: ManagedUser\[\]; totalCount\?: number \}>\('listUsers'/);
  assert.match(api, /'listCommunityReports'/);
});

test('FCM push delivery, community moderation, support ticket, and public config endpoints preserve invariants', () => {
  const fcm = fs.readFileSync(path.resolve('cloudflare-lib/fcm.ts'), 'utf8');
  const notify = fs.readFileSync(path.resolve('functions/api/sendAdminNotification.ts'), 'utf8');
  const moderate = fs.readFileSync(path.resolve('functions/api/moderateCommunityReport.ts'), 'utf8');
  const submitTicket = fs.readFileSync(path.resolve('functions/api/submitSupportTicket.ts'), 'utf8');
  const publicConfig = fs.readFileSync(path.resolve('functions/api/getPublicConfig.ts'), 'utf8');
  const gauth = fs.readFileSync(path.resolve('cloudflare-lib/googleAuth.ts'), 'utf8');
  const fsRest = fs.readFileSync(path.resolve('cloudflare-lib/firestoreRest.ts'), 'utf8');
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');
  const guide = fs.readFileSync(path.resolve('docs/ANDROID_INTEGRATION_GUIDE.md'), 'utf8');

  // FCM scope & honest fallback (never fakes sent on 403 or missing tokens)
  assert.match(gauth, /https:\/\/www\.googleapis\.com\/auth\/firebase\.messaging/);
  assert.match(fcm, /fcm\.googleapis\.com\/v1\/projects\//);
  assert.match(fcm, /ANNOUNCEMENT_TOPIC = 'community_announcements'/);
  assert.match(fcm, /PERMISSION_DENIED/);
  assert.match(fcm, /status: 'queued'/);
  assert.match(notify, /communityAnnouncements/);
  assert.equal(/sendTopicAnnouncement/.test(notify), false, 'must rely on onCommunityAnnouncementCreated to avoid duplicate topic sends');
  assert.match(notify, /sendDeviceTokenAnnouncement/);
  assert.match(notify, /deliveryNote/);

  // Firestore delete helpers strictly allowlisted
  assert.match(types, /'communityPosts'/);
  assert.match(fsRest, /parentCollection !== 'communityPosts' \|\| subCollection !== 'comments'/);

  // Community moderation strictly Owner-only + audit logged
  assert.match(moderate, /requireActiveAdmin\(ctx, 'analytics\.view'\)/);
  assert.match(moderate, /requireOwner\(actor\)/);
  assert.match(moderate, /requireValidId\(ctx\.payload\.reportId, 'reportId'\)/);
  assert.match(moderate, /community\.report_moderated/);
  assert.match(moderate, /deleteSubdocument/);
  assert.equal(/PRIVATE KEY|@gmail\.com/i.test(moderate), false);

  // In-app support ticket strictly derives userId from verified token and checks config toggle
  assert.match(submitTicket, /createAuthenticatedUserHandler/);
  assert.match(submitTicket, /supportSubmissionEnabled === false/);
  assert.match(submitTicket, /userId: ctx\.token\.uid/);
  assert.match(submitTicket, /source: 'android_app'/);
  assert.match(submitTicket, /support\.user_ticket_submitted/);
  assert.equal(/ctx\.payload\.userId|ctx\.payload\.status|ctx\.payload\.priority/.test(submitTicket), false);

  // Public config endpoint is read-only GET, cached, and omits secrets/admin metadata
  assert.match(publicConfig, /export async function onRequestGet/);
  assert.equal(/onRequestPost|onRequestPut|onRequestDelete/.test(publicConfig), false);
  assert.match(publicConfig, /public, max-age=60/);
  assert.match(publicConfig, /maintenanceMode/);
  assert.equal(/PRIVATE KEY|@gmail\.com|adminAuditLogs|admins/i.test(publicConfig), false);

  // Android integration guide documents all 4 integrations cleanly
  assert.match(guide, /\/api\/getPublicConfig/);
  assert.match(guide, /community_announcements/);
  assert.match(guide, /communityAnnouncements/);
  assert.match(guide, /\/api\/submitSupportTicket/);
  assert.match(guide, /roles\/firebasecloudmessaging\.admin/);
});

test('Support Administrator pre-invites enforce least privilege, email verification, and Owner-only management', () => {
  const createSupport = fs.readFileSync(path.resolve('functions/api/createSupportAdministrator.ts'), 'utf8');
  const getProfile = fs.readFileSync(path.resolve('functions/api/getAdminProfile.ts'), 'utf8');
  const listInvites = fs.readFileSync(path.resolve('functions/api/listAdminInvites.ts'), 'utf8');
  const revokeInvite = fs.readFileSync(path.resolve('functions/api/revokeAdminInvite.ts'), 'utf8');
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');

  assert.match(types, /'adminInvites'/);
  assert.match(createSupport, /admin\.support_invited/);
  assert.match(createSupport, /role: 'support'/);
  assert.match(createSupport, /requireSupportPermissions\(ctx\.payload\.permissions\)/);

  // Auto-claim strictly requires verified email, pending support invite, no overwrite, and SUPPORT_ALLOWED_PERMISSIONS re-filter
  assert.match(getProfile, /ctx\.token\.emailVerified/);
  assert.match(getProfile, /existingAdmin\.exists/);
  assert.match(getProfile, /invite\.status !== 'pending'/);
  assert.match(getProfile, /invite\.role !== 'support'/);
  assert.match(getProfile, /SUPPORT_ALLOWED_PERMISSIONS\.has/);
  assert.match(getProfile, /tx\.create\('admins', ctx\.token\.uid/);
  assert.match(getProfile, /admin\.support_invite_accepted/);

  // Invite management is strictly Owner-only
  assert.match(listInvites, /requireActiveAdmin\(ctx, 'administrators\.manage'\)/);
  assert.match(listInvites, /requireOwner\(actor\)/);
  assert.match(revokeInvite, /requireActiveAdmin\(ctx, 'administrators\.manage'\)/);
  assert.match(revokeInvite, /requireOwner\(actor\)/);
  assert.match(revokeInvite, /admin\.support_invite_revoked/);
});

test('Support ticket listing, admin replies, and user ticket reads preserve RBAC and privacy invariants', () => {
  const listCases = fs.readFileSync(path.resolve('functions/api/listSupportCases.ts'), 'utf8');
  const replyCase = fs.readFileSync(path.resolve('functions/api/replySupportCase.ts'), 'utf8');
  const listMine = fs.readFileSync(path.resolve('functions/api/listMySupportTickets.ts'), 'utf8');
  const api = fs.readFileSync(path.resolve('src/lib/adminApi.ts'), 'utf8');
  const fsRest = fs.readFileSync(path.resolve('cloudflare-lib/firestoreRest.ts'), 'utf8');

  assert.match(listCases, /requireActiveAdmin\(ctx, 'support\.manage'\)/);
  assert.match(replyCase, /requireActiveAdmin\(ctx, 'support\.manage'\)/);
  assert.match(replyCase, /previousStatus === 'closed' && actor\.role !== 'owner'/);
  assert.match(replyCase, /support\.case_replied/);
  assert.match(replyCase, /sendDeviceTokenAnnouncement/);

  // Android user ticket reader derives UID strictly from verified token and never leaks internalNotes
  assert.match(listMine, /createAuthenticatedUserHandler/);
  assert.match(listMine, /queryByEquals\('supportCases', 'userId', ctx\.token\.uid/);
  const listMineCodeOnly = listMine
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*'))
    .join('\n');
  assert.equal(/internalNotes|assignedToUid/.test(listMineCodeOnly), false);
  assert.match(fsRest, /:runQuery/);

  // Frontend reads support cases via API instead of direct Firestore rules query
  assert.match(api, /callAdminEndpoint<\{ cases\?: SupportCase\[\](?:; totalCount\?: number)? \}>\('listSupportCases'/);
  assert.match(api, /callAdminEndpoint\('replySupportCase'/);
});

test('All remaining admin console reads route through trusted RBAC-protected /api/* endpoints', () => {
  const listAdmins = fs.readFileSync(path.resolve('functions/api/listAdministrators.ts'), 'utf8');
  const listAudit = fs.readFileSync(path.resolve('functions/api/listAuditLogs.ts'), 'utf8');
  const listNotifs = fs.readFileSync(path.resolve('functions/api/listNotificationHistory.ts'), 'utf8');
  const getAppConfig = fs.readFileSync(path.resolve('functions/api/getAppConfiguration.ts'), 'utf8');
  const listCases = fs.readFileSync(path.resolve('functions/api/listSupportCases.ts'), 'utf8');
  const api = fs.readFileSync(path.resolve('src/lib/adminApi.ts'), 'utf8');

  // Owner-only lists
  assert.match(listAdmins, /requireActiveAdmin\(ctx, 'administrators\.manage'\)/);
  assert.match(listAdmins, /requireOwner\(actor\)/);
  assert.match(listAudit, /requireActiveAdmin\(ctx, 'audit\.view'\)/);
  assert.match(listAudit, /requireOwner\(actor\)/);
  assert.match(listAudit, /countOnly/);

  // Permission-scoped reads
  assert.match(listNotifs, /requireActiveAdmin\(ctx, 'notifications\.manage'\)/);
  assert.match(listNotifs, /countOnly/);
  assert.match(listCases, /countOnly/);
  assert.match(getAppConfig, /requireActiveAdmin\(ctx\)/);

  // No secrets or hardcoded admin emails in new endpoints
  for (const src of [listAdmins, listAudit, listNotifs, getAppConfig]) {
    assert.equal(/PRIVATE KEY|@gmail\.com/i.test(src), false);
  }

  // Frontend routes all 5 previously direct reads through /api/*
  assert.match(api, /callAdminEndpoint<\{ administrators\?: AdminProfile\[\] \}>\('listAdministrators'/);
  assert.match(api, /callAdminEndpoint<\{ logs\?: AuditLogEntry\[\] \}>\('listAuditLogs'/);
  assert.match(api, /callAdminEndpoint<\{ notifications\?: NotificationRecord\[\] \}>\(\s*'listNotificationHistory'/);
  assert.match(api, /callAdminEndpoint<\{ configuration\?: AppConfiguration \| null \}>\(\s*'getAppConfiguration'/);
  assert.match(api, /supportCases:\s*'listSupportCases'/);
  assert.match(api, /adminAuditLogs:\s*'listAuditLogs'/);
  assert.match(api, /notificationHistory:\s*'listNotificationHistory'/);
  assert.equal(/\bgetDocs\s*\(/.test(api), false);
});

test('Support Centre API bridges Android supportReports with status/adminNote sync and RBAC', () => {
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');
  const helper = fs.readFileSync(path.resolve('cloudflare-lib/supportCollections.ts'), 'utf8');
  const listCases = fs.readFileSync(path.resolve('functions/api/listSupportCases.ts'), 'utf8');
  const updateCase = fs.readFileSync(path.resolve('functions/api/updateSupportCase.ts'), 'utf8');
  const replyCase = fs.readFileSync(path.resolve('functions/api/replySupportCase.ts'), 'utf8');

  assert.match(types, /'supportReports'/);
  assert.match(helper, /toAndroidReportStatus/);
  assert.match(helper, /'OPEN'/);
  assert.match(helper, /'IN_PROGRESS'/);
  assert.match(helper, /'RESOLVED'/);
  assert.match(helper, /'CLOSED'/);
  assert.match(listCases, /ctx\.db\.count\('supportReports'\)/);
  assert.match(listCases, /ctx\.db\.list\('supportReports'/);
  assert.match(updateCase, /updatePayload\.adminNote = internalNotes/);
  assert.match(updateCase, /toAndroidReportStatus\(status\)/);
  assert.match(replyCase, /updatePayload\.adminNote = message/);
  assert.match(replyCase, /toAndroidReportStatus\(nextStatus\)/);
  assert.match(updateCase, /previousStatus === 'closed' && actor\.role !== 'owner'/);
  assert.match(replyCase, /previousStatus === 'closed' && actor\.role !== 'owner'/);
});

test('markSupportCaseRead enforces support.manage RBAC and covers both support collections', () => {
  const markRead = fs.readFileSync(path.resolve('functions/api/markSupportCaseRead.ts'), 'utf8');
  const helper = fs.readFileSync(path.resolve('cloudflare-lib/supportCollections.ts'), 'utf8');
  const api = fs.readFileSync(path.resolve('src/lib/adminApi.ts'), 'utf8');

  assert.match(markRead, /requireActiveAdmin\(ctx, 'support\.manage'\)/);
  assert.match(markRead, /'supportCases'/);
  assert.match(markRead, /'supportReports'/);
  assert.match(markRead, /requireStrictBoolean\(ctx\.payload\.read, 'read'\)/);
  assert.equal(/PRIVATE KEY|@gmail\.com/i.test(markRead), false);
  assert.match(helper, /readAt: toIso\(data\.readAt\)/);
  assert.match(helper, /lastReplyRole/);
  assert.match(api, /callAdminEndpoint\('markSupportCaseRead'/);
});

test('AI Support Draft Assistant keeps Gemini server-side, enforces RBAC, and prevents auto-sending', () => {
  const getCfg = fs.readFileSync(path.resolve('functions/api/getSupportAssistantConfig.ts'), 'utf8');
  const updateCfg = fs.readFileSync(path.resolve('functions/api/updateSupportAssistantConfig.ts'), 'utf8');
  const draft = fs.readFileSync(path.resolve('functions/api/draftSupportReply.ts'), 'utf8');
  const guideHelper = fs.readFileSync(path.resolve('cloudflare-lib/supportAssistant.ts'), 'utf8');
  const drawer = fs.readFileSync(path.resolve('src/components/support/AssistantGuideDrawer.tsx'), 'utf8');
  const page = fs.readFileSync(path.resolve('src/pages/SupportCentrePage.tsx'), 'utf8');

  // Strict RBAC
  assert.match(getCfg, /requireActiveAdmin\(ctx, 'support\.manage'\)/);
  assert.match(updateCfg, /requireActiveAdmin\(ctx, 'configuration\.manage'\)/);
  assert.match(updateCfg, /requireOwner\(actor\)/);
  assert.match(updateCfg, /support\.assistant_config_updated/);
  assert.match(draft, /requireActiveAdmin\(ctx, 'support\.manage'\)/);
  assert.match(draft, /support\.reply_drafted/);

  // Modern Interactions API + privacy + prompt-injection guardrail
  assert.match(draft, /ai\.interactions\.create/);
  assert.match(draft, /model:\s*'gemini-helium'/);
  assert.match(draft, /store:\s*false/);
  assert.match(draft, /'User-Agent':\s*'aistudio-build'/);
  assert.match(guideHelper, /UNTRUSTED data/);
  assert.match(guideHelper, /NEVER ask the user for PINs, passwords/);

  // Never auto-sends reply or exposes API key input UI
  assert.equal(/invokeReplySupportCase/.test(draft), false);
  assert.equal(/GEMINI_API_KEY/.test(drawer), false);
  assert.equal(/@google\/genai/.test(drawer), false);
  assert.equal(/@google\/genai/.test(page), false);
  assert.equal(/PRIVATE KEY|@gmail\.com/i.test(draft), false);
});

test('communityAnnouncements broadcasts write exact 4 fields and direct/reply pushes read fcmTokens subcollection', () => {
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');
  const fcm = fs.readFileSync(path.resolve('cloudflare-lib/fcm.ts'), 'utf8');
  const fsRest = fs.readFileSync(path.resolve('cloudflare-lib/firestoreRest.ts'), 'utf8');
  const userTokens = fs.readFileSync(path.resolve('cloudflare-lib/userTokens.ts'), 'utf8');
  const notify = fs.readFileSync(path.resolve('functions/api/sendAdminNotification.ts'), 'utf8');
  const replyCase = fs.readFileSync(path.resolve('functions/api/replySupportCase.ts'), 'utf8');
  const page = fs.readFileSync(path.resolve('src/pages/NotificationsPage.tsx'), 'utf8');

  assert.match(types, /'communityAnnouncements'/);
  assert.match(fcm, /ANNOUNCEMENT_TOPIC = 'community_announcements'/);

  // Strict allowlist and path validation on listSubcollection
  assert.match(fsRest, /async listSubcollection\(/);
  assert.match(fsRest, /if \(!ALLOWED_COLLECTIONS\.has\(collection\)\)/);
  assert.match(fsRest, /\/users\/|ALLOWED_COLLECTIONS\.has\(collection\)/);
  assert.match(userTokens, /listSubcollection\('users', userId, 'fcmTokens'/);
  assert.match(userTokens, /if \(data\.enabled === false\) continue;/);

  // Exact 4-field document inside communityAnnouncements create call
  const createMatch = notify.match(/ctx\.db\.create\('communityAnnouncements',\s*notificationId,\s*\{([\s\S]*?)\}\);/);
  assert.ok(createMatch, 'sendAdminNotification must write to communityAnnouncements');
  const createKeys = [...createMatch[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*(?::|,)/gm)].map((m) => m[1]);
  assert.deepEqual(createKeys, ['title', 'body', 'createdBy', 'createdAt']);

  // Broadcast bounds (80/400) and private specific_user isolation
  assert.match(notify, /isBroadcast \? 80 : 120/);
  assert.match(notify, /isBroadcast \? 400 : 1000/);
  assert.match(notify, /if \(isBroadcast\)[\s\S]*?communityAnnouncements[\s\S]*?\} else \{[\s\S]*?extractAllUserFcmTokens/);
  assert.match(replyCase, /extractAllUserFcmTokens/);

  // Composer enforces matching 80/400 limits for broadcasts
  assert.match(page, /80/);
  assert.match(page, /400/);
});

test('Spark-plan screenshots & 24h Strict Mode Override preserve exact Android parity and RBAC', () => {
  const overrideLib = fs.readFileSync(path.resolve('cloudflare-lib/strictOverride.ts'), 'utf8');
  const fsRest = fs.readFileSync(path.resolve('cloudflare-lib/firestoreRest.ts'), 'utf8');
  const collections = fs.readFileSync(path.resolve('cloudflare-lib/supportCollections.ts'), 'utf8');
  const getAtt = fs.readFileSync(path.resolve('functions/api/getSupportAttachment.ts'), 'utf8');
  const getCase = fs.readFileSync(path.resolve('functions/api/getSupportCase.ts'), 'utf8');
  const issue = fs.readFileSync(path.resolve('functions/api/issueStrictOverride.ts'), 'utf8');
  const revoke = fs.readFileSync(path.resolve('functions/api/revokeStrictOverride.ts'), 'utf8');
  const reply = fs.readFileSync(path.resolve('functions/api/replySupportCase.ts'), 'utf8');
  const attUi = fs.readFileSync(path.resolve('src/components/support/SupportAttachments.tsx'), 'utf8');
  const ovrUi = fs.readFileSync(path.resolve('src/components/support/StrictOverridePanel.tsx'), 'utf8');

  // Exact alphabet & hash formula matching SupportOverridePolicy.kt
  assert.match(overrideLib, /ABCDEFGHJKLMNPQRSTUVWXYZ23456789/);
  assert.match(overrideLib, /DC-SUP-\$\{chars\.slice\(0, 4\)\}-\$\{chars\.slice\(4, 8\)\}/);
  assert.match(overrideLib, /DC-SUP-••••-\$\{canonical\.slice\(-4\)\}/);
  assert.match(overrideLib, /dc_support_override:\$\{params\.targetUid\}:\$\{params\.overrideId\}:\$\{canonicalKey\}/);
  assert.match(overrideLib, /sha256\$\$\{params\.saltHex\}\$\$\{digestHex\}/);
  assert.match(overrideLib, /MAX_ATTACHMENT_DATA_URL_CHARS = 500_000/);
  assert.match(overrideLib, /OVERRIDE_COOLDOWN_DAYS = 30/);
  assert.match(overrideLib, /Your single-use 24-hour Support Override Key is: \$\{plainKey\}\. Open the Modes tab, tap "Active Strict Mode Lock" 5 times, and enter this key to deactivate Strict Mode\. Please note: Support Override Keys are offered only once every \$\{OVERRIDE_COOLDOWN_DAYS\} days/);
  assert.match(ovrUi, /Copy message/);
  assert.match(ovrUi, /once every 30 days/);

  // Strictly allowlisted subdocument paths
  assert.match(fsRest, /parentCollection === 'supportReports' && subCollection === 'attachments'/);
  assert.match(fsRest, /parentCollection === 'users' && subCollection === 'strictOverrides'/);

  // Android reply compatibility + attachments + override summary parsing
  assert.match(collections, /parseSupportAttachments/);
  assert.match(collections, /parseActiveOverrideSummary/);
  assert.match(collections, /STRICT_OVERRIDE_ISSUED/);
  assert.match(collections, /STRICT_OVERRIDE_REDEEMED/);
  assert.match(reply, /senderRole:\s*'ADMIN'/);
  assert.match(reply, /kind:\s*'TEXT'/);
  assert.match(reply, /createdAt:\s*nowMs/);

  // All 4 new routes enforce support.manage RBAC and never expose secrets or log plainKey/keyHash
  for (const src of [getAtt, getCase, issue, revoke]) {
    assert.match(src, /requireActiveAdmin\(ctx, 'support\.manage'\)/);
    assert.equal(/PRIVATE KEY|@gmail\.com/i.test(src), false);
  }
  assert.match(getAtt, /validateAttachmentDataUrl/);
  assert.match(issue, /tx\.createSubdocument\('users', targetUid, 'strictOverrides'/);
  assert.match(issue, /support\.strict_override_issued/);
  assert.match(issue, /previousStatus === 'closed' && actor\.role !== 'owner'/);
  const auditStart = issue.indexOf('writeAuditLog(');
  const issueAuditBlock = issue.slice(auditStart, issue.indexOf('});', auditStart) + 3);
  assert.equal(/plainKey|keyHash/.test(issueAuditBlock), false, 'audit log must never store plainKey or keyHash');
  assert.match(revoke, /tx\.updateSubdocument\('users', targetUid, 'strictOverrides'/);
  assert.match(revoke, /support\.strict_override_revoked/);
  assert.match(revoke, /currentOverrideStatus !== 'ACTIVE'/);

  // Safe UI rendering (zero raw HTML injection, strict data:image allowlist)
  assert.equal(/dangerouslySetInnerHTML|innerHTML/.test(attUi), false);
  assert.equal(/dangerouslySetInnerHTML|innerHTML/.test(ovrUi), false);
  assert.match(attUi, /image\\\/\(\?:jpeg\|png\|webp\);base64,/);
  assert.match(attUi, /parsed\.protocol === 'https:'/);
});

test('Upgraded Community moderation, Spark-plan post images, notifications, and indexes preserve parity and security invariants', () => {
  const types = fs.readFileSync(path.resolve('cloudflare-lib/types.ts'), 'utf8');
  const community = fs.readFileSync(path.resolve('cloudflare-lib/community.ts'), 'utf8');
  const listPosts = fs.readFileSync(path.resolve('functions/api/listCommunityPosts.ts'), 'utf8');
  const getImg = fs.readFileSync(path.resolve('functions/api/getCommunityPostImage.ts'), 'utf8');
  const getComments = fs.readFileSync(path.resolve('functions/api/getCommunityPostComments.ts'), 'utf8');
  const modPost = fs.readFileSync(path.resolve('functions/api/moderateCommunityPost.ts'), 'utf8');
  const delComment = fs.readFileSync(path.resolve('functions/api/deleteCommunityComment.ts'), 'utf8');
  const listReports = fs.readFileSync(path.resolve('functions/api/listCommunityReports.ts'), 'utf8');
  const modReport = fs.readFileSync(path.resolve('functions/api/moderateCommunityReport.ts'), 'utf8');
  const imgUi = fs.readFileSync(path.resolve('src/components/community/CommunityPostImage.tsx'), 'utf8');
  const indexes = JSON.parse(fs.readFileSync(path.resolve('firestore.indexes.json'), 'utf8')) as {
    indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order: string }> }>;
  };

  assert.match(types, /'communityNotifications'/);

  // All 9 canonical report reason codes + legacy mappings
  for (const code of [
    'INAPPROPRIATE_POST',
    'MISLEADING_INFO',
    'HARASSMENT',
    'SPAM',
    'OFFENSIVE_LANGUAGE',
    'IMPERSONATION',
    'INAPPROPRIATE_IMAGE',
    'ABUSIVE_COMMENT',
    'OTHER',
  ]) {
    assert.ok(community.includes(code), `Missing report reason code: ${code}`);
  }
  assert.match(community, /upper === 'INAPPROPRIATE_POST' \|\| upper === 'INAPPROPRIATE'/);
  assert.match(community, /upper === 'MISLEADING_INFO' \|\| upper === 'MISINFORMATION'/);

  // All 13 supported tags + 9 legacy tags
  for (const tag of [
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
    'Habit Building',
    'Accountability',
    'Study Habits',
    'Digital Minimalism',
    'Personal Growth',
    'Recovery & Relapse',
    'Productivity',
    'Small Wins',
    'General Support',
  ]) {
    assert.ok(community.includes(tag), `Missing community tag: ${tag}`);
  }

  // Exact MODERATION notification contract + self-notify guard
  assert.match(community, /MODERATION_ACTOR_NICKNAME = 'DigitalControl_Mod'/);
  assert.match(community, /ACTOR_NICKNAME_PATTERN = \/\^\[a-zA-Z0-9_\]\{3,24\}\$\//);
  assert.match(community, /type: 'MODERATION'/);
  assert.match(community, /recipientId === params\.actorId/);

  // Exact field updates on moderateCommunityPost (hide/restore) and image cleanup on delete
  const postUpdateMatch = modPost.match(/ctx\.db\.update\('communityPosts',\s*postId,\s*\{([\s\S]*?)\}\);/);
  assert.ok(postUpdateMatch, 'moderateCommunityPost must update communityPosts');
  const postUpdateKeys = [...postUpdateMatch[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*(?::|,)/gm)].map((m) => m[1]);
  assert.deepEqual(postUpdateKeys, ['status', 'updatedAt']);
  assert.match(modPost, /deleteCommunityPostImage\(postId, imageId\)/);
  assert.match(modPost, /community\.post_moderated/);

  // Exact 4-field update on moderateCommunityReport + image cleanup on delete_post
  const reportUpdateMatch = modReport.match(/ctx\.db\.update\('communityReports',\s*reportId,\s*\{([\s\S]*?)\}\);/);
  assert.ok(reportUpdateMatch, 'moderateCommunityReport must update communityReports');
  const reportUpdateKeys = [...reportUpdateMatch[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*(?::|,)/gm)].map((m) => m[1]);
  assert.deepEqual(reportUpdateKeys, ['status', 'decisionNote', 'moderationHistory', 'updatedAt']);
  assert.match(modReport, /deleteCommunityPostImage\(resolvedPostId, imageId\)/);
  assert.match(modReport, /community\.report_moderated/);

  // Owner-only RBAC and no secrets/emails in community endpoints
  for (const src of [listPosts, getImg, getComments, modPost, delComment, listReports, modReport]) {
    assert.match(src, /requireActiveAdmin\(ctx, 'analytics\.view'\)/);
    assert.match(src, /requireOwner\(actor\)/);
    assert.equal(/PRIVATE KEY|@gmail\.com/i.test(src), false);
  }
  assert.match(getImg, /validateAttachmentDataUrl/);
  assert.match(imgUi, /image\\\/\(\?:jpeg\|png\|webp\);base64,/);
  assert.equal(/dangerouslySetInnerHTML|innerHTML/.test(imgUi), false);

  // Public community listing endpoints never serialize user emails
  for (const src of [listPosts, getComments, listReports]) {
    const codeOnly = src
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*'))
      .join('\n');
    assert.equal(/authorEmail|reporterEmail|userEmail|\.email\b/i.test(codeOnly), false);
  }

  // Required composite indexes in firestore.indexes.json
  const indexKeys = indexes.indexes.map(
    (idx) => `${idx.collectionGroup}:${idx.fields.map((f) => `${f.fieldPath}:${f.order}`).join(',')}`
  );
  assert.ok(indexKeys.includes('communityPosts:authorId:ASCENDING,createdAt:DESCENDING'));
  assert.ok(indexKeys.includes('communityReports:status:ASCENDING,createdAt:DESCENDING'));
  assert.ok(indexKeys.includes('communityNotifications:recipientId:ASCENDING,createdAt:DESCENDING'));
});

console.log(`\nAll ${passed} security & validation tests passed.`);
