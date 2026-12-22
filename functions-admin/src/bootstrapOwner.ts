import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

/**
 * Trusted one-time server-side script to provision the SINGLETON Owner Administrator.
 * Run strictly from a trusted local terminal or Google Cloud Shell using
 * Application Default Credentials:
 *
 *   # 1. Dry run (validates project, Auth user, UID, email, lock & schema without writing):
 *   OWNER_EMAIL="you@example.com" OWNER_UID="<firebase-auth-uid>" DRY_RUN=true npm run bootstrap:owner
 *
 *   # 2. Execute once (requires explicit confirmation):
 *   OWNER_EMAIL="you@example.com" OWNER_UID="<firebase-auth-uid>" CONFIRM_BOOTSTRAP=YES npm run bootstrap:owner
 *
 * Safeguards:
 * - Never embeds service-account credentials, passwords, or private keys.
 * - Never assigns the legacy `admin: true` custom claim.
 * - Validates project ID, env project overrides, verified email, optional expected UID,
 *   and enabled Auth account status before attempting any database read/write.
 * - Runs inside a Firestore transaction with a singleton lock document
 *   (`systemLocks/owner_bootstrap`) and `tx.create()` so concurrent runs cannot
 *   create two Owners or overwrite an existing Owner/Support record.
 */

const PROJECT_ID = 'gen-lang-client-0268692725';
const DATABASE_ID = 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98';
const OWNER_LOCK_PATH = 'systemLocks/owner_bootstrap';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

const OWNER_PERMISSIONS = [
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
] as const;

function assertProjectMatch(): void {
  const candidates = [
    ['GOOGLE_CLOUD_PROJECT', process.env.GOOGLE_CLOUD_PROJECT],
    ['GCLOUD_PROJECT', process.env.GCLOUD_PROJECT],
    ['FIREBASE_PROJECT_ID', process.env.FIREBASE_PROJECT_ID],
  ] as const;

  for (const [envName, envVal] of candidates) {
    const trimmed = envVal?.trim();
    if (trimmed && trimmed !== PROJECT_ID) {
      throw new Error(
        `Project mismatch: ${envName} is "${trimmed}", expected "${PROJECT_ID}". Aborting.`
      );
    }
  }
}

async function main() {
  assertProjectMatch();

  const email = process.env.OWNER_EMAIL?.trim().toLowerCase() ?? '';
  const expectedUid = process.env.OWNER_UID?.trim() ?? '';
  const displayName = (process.env.OWNER_NAME?.trim() || 'Owner Administrator').trim();
  const isDryRun =
    process.env.DRY_RUN === 'true' || process.argv.includes('--dry-run');
  const isConfirmed =
    process.env.CONFIRM_BOOTSTRAP === 'YES' || process.argv.includes('--confirm');

  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new Error(
      'Set a valid OWNER_EMAIL environment variable before running bootstrap:owner.'
    );
  }
  if (expectedUid && !ID_PATTERN.test(expectedUid)) {
    throw new Error('OWNER_UID contains invalid characters or exceeds 128 characters.');
  }
  if (displayName.length < 1 || displayName.length > 100) {
    throw new Error('OWNER_NAME must be between 1 and 100 characters.');
  }
  if (!isDryRun && !isConfirmed) {
    throw new Error(
      'Safety guard: pass DRY_RUN=true to simulate, or CONFIRM_BOOTSTRAP=YES (--confirm) to execute against Firestore.'
    );
  }

  initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });

  const db = getFirestore(DATABASE_ID);
  const auth = getAuth();

  const user = await auth.getUserByEmail(email);
  if (!ID_PATTERN.test(user.uid)) {
    throw new Error(`Resolved Firebase Auth UID "${user.uid}" failed ID format validation.`);
  }
  if (expectedUid && user.uid !== expectedUid) {
    throw new Error(
      `UID mismatch: Firebase Auth account for ${email} has UID "${user.uid}", expected "${expectedUid}". Aborting.`
    );
  }
  if ((user.email ?? '').trim().toLowerCase() !== email) {
    throw new Error('Resolved Firebase Auth email does not exactly match OWNER_EMAIL. Aborting.');
  }
  if (user.disabled) {
    throw new Error(`Account ${email} is disabled in Firebase Auth. Refusing Owner provisioning.`);
  }
  if (!user.emailVerified) {
    throw new Error(`Account ${email} must have emailVerified=true before Owner provisioning.`);
  }

  const lockRef = db.doc(OWNER_LOCK_PATH);
  const ownerRef = db.collection('admins').doc(user.uid);
  const auditRef = db.collection('adminAuditLogs').doc(`bootstrap_${user.uid}`);
  const ownerQuery = db.collection('admins').where('role', '==', 'owner').limit(1);

  if (isDryRun) {
    const [lockSnap, existingOwners, existingTarget, existingAudit] = await Promise.all([
      lockRef.get(),
      ownerQuery.get(),
      ownerRef.get(),
      auditRef.get(),
    ]);

    if (lockSnap.exists) {
      throw new Error(`Dry-run check failed: singleton lock already exists at /${OWNER_LOCK_PATH}.`);
    }
    if (!existingOwners.empty) {
      throw new Error(
        `Dry-run check failed: singleton Owner already exists (${existingOwners.docs[0].id}).`
      );
    }
    if (existingTarget.exists) {
      throw new Error(
        `Dry-run check failed: /admins/${user.uid} already exists (role: ${String(existingTarget.data()?.role ?? 'unknown')}). Refusing overwrite.`
      );
    }
    if (existingAudit.exists) {
      throw new Error(
        `Dry-run check failed: bootstrap audit entry /adminAuditLogs/bootstrap_${user.uid} already exists.`
      );
    }

    console.log(
      [
        '[DRY RUN] All safety checks passed. No data was written.',
        `  Project ID:   ${PROJECT_ID}`,
        `  Database ID:  ${DATABASE_ID}`,
        `  Owner UID:    ${user.uid}`,
        `  Owner Email:  ${email}`,
        `  Display Name: ${displayName}`,
        `  Role:         owner`,
        `  Permissions:  ${OWNER_PERMISSIONS.length} (${OWNER_PERMISSIONS.join(', ')})`,
        `  Lock Path:    /${OWNER_LOCK_PATH}`,
        `  Audit Path:   /adminAuditLogs/bootstrap_${user.uid}`,
      ].join('\n')
    );
    return;
  }

  // Enforce singleton Owner invariant and non-overwrite atomically.
  await db.runTransaction(async (tx) => {
    const [lockSnap, existingOwners, existingTarget, existingAudit] = await Promise.all([
      tx.get(lockRef),
      tx.get(ownerQuery),
      tx.get(ownerRef),
      tx.get(auditRef),
    ]);

    if (lockSnap.exists) {
      throw new Error(
        `Singleton Owner bootstrap lock already exists (/${OWNER_LOCK_PATH}). Aborting without changes.`
      );
    }
    if (!existingOwners.empty) {
      throw new Error(
        `Singleton Owner already exists (${existingOwners.docs[0].id}). Aborting without changes.`
      );
    }
    if (existingTarget.exists) {
      const existingRole = String(existingTarget.data()?.role ?? 'unknown');
      throw new Error(
        `Administrator record /admins/${user.uid} already exists with role "${existingRole}". Aborting to prevent overwrite.`
      );
    }
    if (existingAudit.exists) {
      throw new Error(
        `Bootstrap audit record /adminAuditLogs/bootstrap_${user.uid} already exists. Aborting without changes.`
      );
    }

    tx.create(lockRef, {
      ownerUid: user.uid,
      lockedAt: FieldValue.serverTimestamp(),
      createdBy: 'system_bootstrap',
    });

    tx.create(ownerRef, {
      uid: user.uid,
      email,
      displayName,
      role: 'owner',
      active: true,
      permissions: [...OWNER_PERMISSIONS],
      createdBy: 'system_bootstrap',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.create(auditRef, {
      eventId: `bootstrap_${user.uid}`,
      actorUid: 'system_bootstrap',
      actorRole: 'system',
      action: 'owner.bootstrapped',
      targetResource: `admins/${user.uid}`,
      result: 'success',
      metadata: { email, uid: user.uid, lockPath: OWNER_LOCK_PATH },
      timestamp: FieldValue.serverTimestamp(),
    });
  });

  console.log(`Provisioned singleton Owner Administrator for project ${PROJECT_ID} (${user.uid}).`);
}

main().catch((err) => {
  console.error('Bootstrap failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
