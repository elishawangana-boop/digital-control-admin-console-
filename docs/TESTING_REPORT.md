# Testing & Verification Report

_Last updated after P0/P1 pre-deployment hardening._

## Automated Checks Verified
1. **Root TypeScript Validation (`npm run lint` / `tsc --noEmit`)**: **PASSED** (0 errors across the frontend codebase).
2. **Frontend Production Build (`npm run build` / Vite)**: **PASSED**; outputs SPA bundle to `dist/` including `public/_redirects`. Verified that the Preview Mode UI string (`Inspect console layout`) is tree-shaken out of the production bundle via `import.meta.env.DEV`.
3. **Security & Validation Suite (`npx tsx tests/security-invariants.test.ts`)**: **19 / 19 PASSED**:
   - Preserves all 4 existing community notification trigger names (`onCommunityPostCreated`, `onCommunityAnnouncementCreated`, `onCommunityCommentCreated`, `onCommunityLikeCreated`).
   - Support default permissions exclude all Owner-only keys.
   - `sanitizeSupportPermissions` strips privilege escalation attempts.
   - `isValidId` blocks path traversal, whitespace, and oversized IDs.
   - `isValidEmail`, `validateSupportCaseInput`, `validateSupportAdminInput`, `validateNotificationInput`, and `validateRemoteConfigInput` (including version character allowlist).
   - `csvEscape` neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`).
   - `shortenId` safely truncates long IDs.
   - `bootstrapOwner.ts` uses `runTransaction`, singleton lock (`systemLocks/owner_bootstrap`), `tx.create()` (zero `.set()` calls), `user.disabled` & `user.emailVerified` checks, `DRY_RUN`/`CONFIRM_BOOTSTRAP` guards, and never assigns `admin: true`.
   - `functions-admin/src/index.ts` exports all 9 handlers with transactions, `tx.create()`, closed-case terminal-state lock for Support Admins, strict boolean validation, atomic `ref.create()` notification dedup, `ensureUserExists` checks, and never assigns `admin: true`.
   - `src/lib/adminApi.ts` removes the unsafe direct Firestore `updateDoc` fallback on `supportCases`.
   - Preview Mode is strictly gated behind `import.meta.env.DEV` in both `AuthContext.tsx` and `LoginView.tsx`.
   - `DRAFT_firestore.rules` locks direct client writes across `admins`, `adminAuditLogs`, `supportCases`, `appConfiguration`, `notificationHistory`, and `systemLocks`, and validates `assignedToUid`, `updatedBy`, and version strings.
   - `src/lib/firebase.ts` uses an optional `import.meta.glob` fallback so Cloudflare Pages builds succeed even if `firebase-applet-config.json` is omitted from GitHub.
   - Frontend `src/` contains zero hardcoded personal emails, zero private key markers, and zero `firebase-admin` imports.
4. **Cloud Functions Build (`npm --prefix functions-admin install && npm --prefix functions-admin run build`)**: **PASSED** (`tsc` exited 0, compiled to `functions-admin/lib/`).
   - *Observed non-blocking npm warnings:* transitive `@firebase/util@1.15.4` reported `EBADENGINE` expecting `node >=24.12.0` on Node `v22.24.0`; transitive deprecation notices for `node-domexception@1.0.0` and `uuid@9.0.1`. Verify compatibility under your target Node 22 Cloud Functions runtime or test with Firebase Emulator before deployment.

## Hardening Summary Applied (No Production Changes Made)
- **`functions-admin/src/bootstrapOwner.ts`**: Transactional singleton lock + `tx.create()` preventing race conditions and overwriting existing Owner or Support records; disabled-account & verified-email checks; explicit `DRY_RUN=true` or `CONFIRM_BOOTSTRAP=YES` safety guard.
- **`functions-admin/src/index.ts`**: Strict payload-object, string, boolean, ID, email, and version validation across all 9 callables; transactional create/update/delete; non-overwrite Support Admin creation; closed-case lock for Support Admins; preserves existing case assignment unless explicitly updated; atomic `ref.create()` notification deduplication; throttled login & denied-attempt audit logs; rejects invalid roles.
- **`src/lib/adminApi.ts`**: Removed direct Firestore `updateDoc` fallback; `fetchVerifiedAdminProfile` falls back strictly on `functions/not-found` or `functions/unimplemented` (never masking `internal` errors); rejects unknown roles.
- **`src/lib/firebase.ts`**: Switched `firebase-applet-config.json` from a hard static import to an optional eager `import.meta.glob` fallback.
- **`src/context/AuthContext.tsx` & `src/components/auth/LoginView.tsx`**: Restricted Preview Mode strictly to development builds (`import.meta.env.DEV === true`).
- **`DRAFT_firestore.rules`**: Draft-only updates locking all client writes on the 5 admin collections plus `systemLocks/{lockId}`, validating `assignedToUid`/`updatedBy` with `isValidId` and version fields with `isValidVersion`, and documenting Android read/submission merge decisions.

## Remaining Work (Requires Your Approval / External Repos)
1. **Production Rule Merge**: Inspect live `firestore.rules` and merge `DRAFT_firestore.rules` additively while preserving all Android collections and legacy `admin: true` behavior. Decide whether Android clients need `allow get` on `/appConfiguration/global`.
2. **Existing Cloud Functions Integration**: Mount the 9 compiled handlers from `functions-admin/` alongside the 4 preserved community triggers in `functions/index.js` without overwriting them.
3. **Notification Delivery Worker**: `sendAdminNotification` atomically queues records as `status: 'queued'`; connect it to your FCM delivery worker before expecting real push delivery.
4. **End-User Support Submission**: `createSupportCase` is admin-only (`support.manage`); add a separate verified user-facing callable if Android users should submit cases directly.
5. **Firebase App Check**: Wire `VITE_FIREBASE_APP_CHECK_SITE_KEY` in `src/lib/firebase.ts` and enable `enforceAppCheck: true` on callables once App Check is registered in Firebase Console.
6. **Owner Bootstrap**: Run `DRY_RUN=true` then `CONFIRM_BOOTSTRAP=YES` locally with Application Default Credentials after deploying the functions and rules (do not execute inside AI Studio).
7. **GitHub & Cloudflare Pages**: Push the project to GitHub, configure the 8 `VITE_FIREBASE_*` environment variables in Cloudflare Pages, restrict the Web API key HTTP referrers in Google Cloud Console, and add your Pages domain to Firebase Auth Authorized Domains.
8. **Live End-to-End Verification**: Test real Google sign-in, RBAC, audit logging, support triage, config toggles, and existing Android community triggers against staging/production before full rollout.
