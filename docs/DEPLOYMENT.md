# Deployment — Cloudflare Pages

## Build Settings
Connect your GitHub repository to Cloudflare Pages and configure:
- **Framework preset**: Vite
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Node.js version**: 20 or 22

## SPA Routing Fallback
`public/_redirects` is included in the repository:
```text
/* /index.html 200
```
This ensures refreshing any React Router route (`/users`, `/diagnostics`, `/support`, `/audit-logs`, etc.) serves `index.html`.

## Environment Variables
Add these **public** variables under Cloudflare Pages → Settings → Environment variables (for both Production and Preview):
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIRESTORE_DATABASE_ID`
- `VITE_FIREBASE_FUNCTIONS_REGION`

**Security rule**: Never place Firebase Admin SDK credentials, private keys, or service-account JSON in any `VITE_*` variable.

## Authorized Domains
Add your Cloudflare Pages production domain (`*.pages.dev` and any custom domain) to Firebase Console → Authentication → Settings → Authorized domains so Google sign-in popups succeed.

## Backend & Firestore Rules Deployment Checklist (Run in Google Cloud Shell)
Do **not** deploy `functions/` (`codebase: "default"`) unless you intend to update the existing Android community notification triggers (`onCommunityPostCreated`, `onCommunityAnnouncementCreated`, `onCommunityCommentCreated`, `onCommunityLikeCreated`).

1. **Back up live files**: Copy and save the currently published rules from Firebase Console → Firestore Database (`ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`) → Rules, plus your live `firebase.json` and `functions/index.js`.
2. **Review `PROPOSED_MERGED_firestore.rules`**:
   - Keeps every existing Android collection and legacy `admin: true` helper unchanged.
   - Adds `dcAdmin_*` helpers and locks all client writes on `/systemLocks`, `/admins`, `/adminAuditLogs`, `/supportCases`, `/appConfiguration`, and `/notificationHistory`.
   - Keeps conservative defaults: no broad direct `/communityReports` access, no unreviewed Android `/appConfiguration` access, and `/users` `allow list: if false;` preserved.
3. **Test merged rules in Firebase Emulator** (requires Java 11+) covering unauthenticated, normal user, legacy `admin: true`, Owner, Support Admin, nested `/likes` & `/comments`, and client write denials on all 6 admin collections.
4. **Configure `firebase.json` with BOTH named Firestore DB & isolated Functions codebase** (see `docs/firebase.json.example`):
   - `"firestore": [{ "database": "ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98", "rules": "PROPOSED_MERGED_firestore.rules" }]`
   - `"functions"`: keep existing `"codebase": "default"` untouched and add `"codebase": "admin"` (`source: "functions-admin"`, `runtime: "nodejs22"`).
5. **Deploy only Admin Functions**:
   ```bash
   firebase deploy --only functions:admin --project gen-lang-client-0268692725
   ```
6. **Confirm existing Android triggers remain active** (`onCommunityPostCreated`, `onCommunityAnnouncementCreated`, `onCommunityCommentCreated`, `onCommunityLikeCreated`) and verify `getAdminProfile` no longer returns HTTP `404`.
7. **Publish merged Firestore rules to the NAMED database** (verify `firebase.json` contains `"database": "ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98"` so rules do NOT deploy to `(default)`):
   ```bash
   firebase deploy --only firestore:rules --project gen-lang-client-0268692725
   ```
8. **Run Owner bootstrap dry-run**:
   ```bash
   GOOGLE_CLOUD_PROJECT="gen-lang-client-0268692725" \
   FIRESTORE_DATABASE_ID="ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98" \
   OWNER_EMAIL="elishawangana@gmail.com" \
   OWNER_UID="Im5ZVpmfaacsGFYvylg4Y4DuMn63" \
   DRY_RUN=true \
   node functions-admin/lib/bootstrapOwner.js
   ```
9. **Run one-time Owner bootstrap** (only after dry-run matches your verified Auth record):
   ```bash
   GOOGLE_CLOUD_PROJECT="gen-lang-client-0268692725" \
   FIRESTORE_DATABASE_ID="ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98" \
   OWNER_EMAIL="elishawangana@gmail.com" \
   OWNER_UID="Im5ZVpmfaacsGFYvylg4Y4DuMn63" \
   CONFIRM_BOOTSTRAP=YES \
   node functions-admin/lib/bootstrapOwner.js
   ```
10. **Verify live production**: Call `getAdminProfile` as the authenticated Owner, sign in at `https://digital-control-admin-console.pages.dev/`, confirm Owner privileges load cleanly, test Support Admin creation & least-privilege RBAC, verify audit logs append, and verify Android community flows remain intact.

