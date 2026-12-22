# Testing & Verification Report

_Last updated after line-by-line audit of the supplied production Firestore rules and generation of `PROPOSED_MERGED_firestore.rules`._

## Automated Checks Verified (Local Workspace Only)
1. **Root TypeScript Validation (`npm run lint` / `tsc --noEmit`)**: **PASSED** (0 errors across the frontend codebase).
2. **Frontend Production Build (`npm run build` / Vite)**: **PASSED**; outputs SPA bundle to `dist/` including `public/_redirects`. Verified that the Preview Mode UI string (`Inspect console layout`), personal emails, `PRIVATE KEY`, and `firebase-admin` are absent from `dist/`. Builds succeed without `firebase-applet-config.json`.
3. **Security & Validation Suite (`npx tsx tests/security-invariants.test.ts`)**: **33 / 33 PASSED**:
   - All prior 31 invariants (4 preserved community triggers, 10 Owner permissions sync, least-privilege Support defaults, escalation stripping, validation bounds, CSV formula escaping, `bootstrapOwner.ts` transactional lock/guards, all 9 `functions-admin` handlers, no unsafe `updateDoc` fallback, dev-only Preview Mode, clean `src/`, `DRAFT_firestore.rules`, `docs/MERGE_PATCH_firestore.rules`, `PROPOSED_MERGED_firestore.rules` structure/collisions/braces, `/communityReports` alignment, legacy `admin: true` isolation, policy-matrix simulator).
   - **Named database & strict email test**: Confirms `docs/firebase.json.example`, `functions-admin/src/index.ts`, and `functions-admin/src/bootstrapOwner.ts` all explicitly target `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98` (`europe-west2`), and `requireActiveAdmin` fails closed on missing/non-string emails.
   - **Conservative Android boundaries test**: Confirms `/users` `allow list: if false;`, nested `/likes` & `/comments` untouched, `/communityReports` untouched by `dcAdmin_*`, and `/appConfiguration` closed to unreviewed Android reads.
4. **Cloud Functions Build (`npm --prefix functions-admin run build`)**: **PASSED** (`tsc` exited 0; all 9 `onCall` exports rebuilt in `functions-admin/lib/index.js`).
5. **Bootstrap Safety-Guard Smoke Test**: `node functions-admin/lib/bootstrapOwner.js` without `DRY_RUN=true` or `CONFIRM_BOOTSTRAP=YES` exited with code `1` (`BOOTSTRAP_GUARD_OK`) before contacting Firebase.

## Live Read-Only & Environment Checks Executed
- `POST https://europe-west2-gen-lang-client-0268692725.cloudfunctions.net/getAdminProfile` → **HTTP 404** (still **not deployed**).
- `firebase login:list` → **No authorized accounts** (`gcloud` is not installed; no service-account/credential env vars present).
- **Java / Emulator availability**: `java` is **not installed** and `sudo` is unavailable (`uid=1000(appuser)`), so the live **Firebase Firestore Rules Emulator** could **NOT** be executed inside this container.

## Tests NOT Yet Run (Require Java / Authenticated Environment)
- **Firebase Firestore Rules Emulator** against `PROPOSED_MERGED_firestore.rules`: **BLOCKED** here (no Java). Run in Google Cloud Shell or a machine with Java 11+.
- **Owner Bootstrap Dry-Run & Live Execution**: **BLOCKED** here (no Firebase/GCP auth).
- **Live End-to-End Sign-In, RBAC, Support Admin Creation, & Android Trigger Regression**: **BLOCKED** here (requires `functions:admin` deploy, merged rules publish, and live `/admins/{uid}` provisioning).

## Bugs Fixed During Final Pre-Deployment Audit (Local Only)
1. **Named Firestore DB targeting in `docs/firebase.json.example`**: Added `"firestore": [{ "database": "ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98", "rules": "PROPOSED_MERGED_firestore.rules" }]` so rules do not accidentally deploy to `(default)`.
2. **Fail-closed email check in `functions-admin/src/index.ts`**: Tightened `requireActiveAdmin()` to reject missing/non-string emails on either the auth token or `/admins/{uid}` doc (matching `dcAdmin_hasActiveRecord()`).
3. **Collection name mismatch (`/reports` → `/communityReports`)**: Fixed in `src/lib/adminApi.ts`, `src/pages/OverviewPage.tsx` (gated to Owner `analytics.view`), `src/pages/AnalyticsPage.tsx`, and `docs/MERGE_PATCH_firestore.rules`.
4. **Complete proposed merged rules file created**: Saved at `/PROPOSED_MERGED_firestore.rules`.

## Remaining Decisions & Work (Requires Your Approval / External Environment)
1. **Emulator-Test & Publish `PROPOSED_MERGED_firestore.rules`**: Test in Firebase Emulator (with Java 11+ / Cloud Shell), decide on the 3 documented optional notes (`/communityReports` direct Owner read, `/appConfiguration/global` Android read, `/users` backend callable), then publish with your approval.
2. **Deploy Separate Admin Functions Codebase**: Configure `firebase.json` with `"codebase": "admin"` (`docs/firebase.json.example`) and run `firebase deploy --only functions:admin --project gen-lang-client-0268692725`.
3. **Run One-Time Owner Bootstrap**: Run `DRY_RUN=true` first, verify `elishawangana@gmail.com` (`Im5ZVpmfaacsGFYvylg4Y4DuMn63`), then run with `CONFIRM_BOOTSTRAP=YES`.
4. **Notification Delivery Worker**: Wire an FCM worker to process `notificationHistory` documents written with `status: 'queued'`.
5. **Firebase App Check**: Register App Check, set `VITE_FIREBASE_APP_CHECK_SITE_KEY`, and enable `enforceAppCheck: true` after rollout stabilizes.
6. **Live End-to-End Verification**: Verify real Owner Google sign-in, Support Admin creation & least-privilege RBAC, immutable audit logs, and all 4 preserved Android community triggers.


