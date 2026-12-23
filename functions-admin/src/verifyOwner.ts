import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

/**
 * Strictly read-only Firebase Authentication verification script for the
 * intended Digital Control Owner Administrator account.
 *
 * Guarantees:
 * - Zero Firestore reads or writes.
 * - Zero modifications to Firebase Authentication users or custom claims.
 * - Zero hardcoded personal emails, UIDs, keys, passwords, or tokens.
 * - Fails closed on project/database mismatch, UID/email mismatch,
 *   unverified email, or disabled account.
 *
 * Usage (in Google Cloud Shell or authenticated terminal with ADC):
 *   OWNER_EMAIL="you@example.com" OWNER_UID="<firebase-auth-uid>" npm run verify:owner
 */

const PROJECT_ID = 'gen-lang-client-0268692725';
const DATABASE_ID = 'ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function assertTargetMatch(): void {
  const projectCandidates = [
    ['GOOGLE_CLOUD_PROJECT', process.env.GOOGLE_CLOUD_PROJECT],
    ['GCLOUD_PROJECT', process.env.GCLOUD_PROJECT],
    ['FIREBASE_PROJECT_ID', process.env.FIREBASE_PROJECT_ID],
  ] as const;

  for (const [envName, envVal] of projectCandidates) {
    const trimmed = envVal?.trim();
    if (trimmed && trimmed !== PROJECT_ID) {
      throw new Error(
        `Project mismatch: ${envName} is "${trimmed}", expected "${PROJECT_ID}". Aborting.`
      );
    }
  }

  const dbOverride = process.env.FIRESTORE_DATABASE_ID?.trim();
  if (dbOverride && dbOverride !== DATABASE_ID) {
    throw new Error(
      `Database mismatch: FIRESTORE_DATABASE_ID is "${dbOverride}", expected "${DATABASE_ID}". Aborting.`
    );
  }
}

async function main() {
  assertTargetMatch();

  const email = process.env.OWNER_EMAIL?.trim().toLowerCase() ?? '';
  const expectedUid = process.env.OWNER_UID?.trim() ?? '';

  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new Error('Set a valid OWNER_EMAIL environment variable before running verify:owner.');
  }
  if (!expectedUid || !ID_PATTERN.test(expectedUid)) {
    throw new Error('Set a valid OWNER_UID environment variable before running verify:owner.');
  }

  initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });

  const auth = getAuth();
  const user = await auth.getUserByEmail(email);

  const report = {
    mode: 'read_only_auth_verification',
    projectId: PROJECT_ID,
    expectedDatabaseId: DATABASE_ID,
    uid: user.uid,
    uidMatches: user.uid === expectedUid,
    email: user.email ?? null,
    emailMatches: (user.email ?? '').trim().toLowerCase() === email,
    emailVerified: user.emailVerified,
    disabled: user.disabled,
    providers: user.providerData.map((p) => p.providerId),
    hasLegacyAdminClaim: user.customClaims?.admin === true,
    customClaimKeys: Object.keys(user.customClaims ?? {}),
  };

  console.log(JSON.stringify(report, null, 2));

  if (!report.uidMatches) {
    throw new Error('UID mismatch: resolved Firebase Auth UID does not match OWNER_UID.');
  }
  if (!report.emailMatches) {
    throw new Error('Email mismatch: resolved Firebase Auth email does not match OWNER_EMAIL.');
  }
  if (!report.emailVerified) {
    throw new Error('Account email is not verified (emailVerified=false).');
  }
  if (report.disabled) {
    throw new Error('Account is disabled in Firebase Authentication.');
  }

  console.log('Owner account read-only verification PASSED. No resources were modified.');
}

main().catch((err) => {
  console.error('Owner verification failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
