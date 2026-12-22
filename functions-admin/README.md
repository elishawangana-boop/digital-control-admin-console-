# Additive Admin Cloud Functions (`functions-admin`)

These Firebase Cloud Functions v2 handlers target:
- **Project**: `gen-lang-client-0268692725`
- **Region**: `europe-west2`
- **Named Firestore Database**: `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`
- **Runtime**: Node.js 22

## Preservation Notice
This folder is intentionally isolated from your existing Android backend `functions/index.js`.
Do **not** replace `functions/index.js` or alter its four community triggers:
- `onCommunityPostCreated`
- `onCommunityAnnouncementCreated`
- `onCommunityCommentCreated`
- `onCommunityLikeCreated`

## Build & Review Steps (Manual Approval Required)
1. Review `src/index.ts` alongside your existing `functions/index.js`.
2. Build TypeScript inside this directory:
   ```bash
   cd functions-admin
   npm install
   npm run build
   ```
3. Run the **dry-run** first from a trusted terminal or Google Cloud Shell using Application Default Credentials (writes nothing):
   ```bash
   OWNER_EMAIL="<verified-owner-email>" OWNER_UID="<firebase-auth-uid>" OWNER_NAME="EW Digital Labs" npm run bootstrap:owner:dry-run
   ```
4. After verifying dry-run output, execute the **one-time** Owner bootstrap with explicit confirmation:
   ```bash
   OWNER_EMAIL="<verified-owner-email>" OWNER_UID="<firebase-auth-uid>" OWNER_NAME="EW Digital Labs" CONFIRM_BOOTSTRAP=YES npm run bootstrap:owner
   ```
5. Only after explicit review, re-export the admin handlers additively from your existing `functions/index.js` (or deploy them as a named codebase in `firebase.json` so existing triggers remain untouched).
