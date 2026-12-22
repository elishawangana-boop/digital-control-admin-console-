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
  assert.match(src, /assertProjectMatch/);
  assert.match(src, /OWNER_UID/);
  assert.match(src, /user\.uid !== expectedUid/);
  assert.match(src, /user\.disabled/);
  assert.match(src, /user\.emailVerified/);
  assert.match(src, /CONFIRM_BOOTSTRAP/);
  assert.match(src, /DRY_RUN/);
  assert.equal(/setCustomUserClaims/.test(src), false, 'must never assign legacy admin: true claim');
  assert.equal(/elishawangana@gmail\.com/i.test(src), false, 'bootstrapOwner must not hardcode personal email');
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
  assert.match(src, /data\.uid !== undefined && data\.uid !== uid/);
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
  assert.equal(/updateDoc\(/.test(src), false, 'adminApi must not bypass Cloud Functions with updateDoc');
  assert.match(src, /httpsCallable\(functions, 'updateSupportCase'\)/);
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

console.log(`\nAll ${passed} security & validation tests passed.`);
