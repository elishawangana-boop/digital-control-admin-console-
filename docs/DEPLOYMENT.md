# Deployment Guide — Digital Control Admin Console

## Part A — Frontend (Cloudflare Pages)

### Build Settings
Connect your GitHub repository to Cloudflare Pages and configure:
- **Framework preset**: Vite
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Node.js version**: 20 or 22

### SPA Routing Fallback
`public/_redirects` is included in the repository:
```text
/* /index.html 200
```
This ensures refreshing any React Router route (`/users`, `/diagnostics`, `/support`, `/audit-logs`, etc.) serves `index.html`.

### Public Environment Variables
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

### Authorized Domains
Add your Cloudflare Pages production domain (`digital-control-admin-console.pages.dev` and any custom domain) to **Firebase Console → Authentication → Settings → Authorized domains** so Google sign-in popups succeed.

---

## Part B (Free, Recommended) — Cloudflare Pages Functions Backend ($0, No Card)

The repository now includes all **9** admin backend endpoints directly under `functions/api/*` (powered by shared Web Crypto helpers in `cloudflare-lib/`). They deploy automatically alongside the frontend on Cloudflare Pages with **$0 cost and no Firebase Blaze upgrade**.

- `public/_routes.json` routes **only** `/api/*` through Functions so static pages stay free.
- `functions-admin/` is kept untouched as a backup if you ever move to Firebase Blaze later.
- Your 4 existing Android community triggers are never touched.

### 1. Create One Dedicated Service Account in Google Cloud Shell
Run once in Google Cloud Shell (free on Spark — no credit card required):
```bash
PROJECT_ID="gen-lang-client-0268692725"
SA_NAME="dc-admin-cf-backend"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud iam service-accounts create "$SA_NAME" \
  --project="$PROJECT_ID" \
  --display-name="Digital Control Cloudflare Admin Backend"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/datastore.user"

gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/firebaseauth.admin"

gcloud iam service-accounts keys create /tmp/dc-cf-key.json \
  --iam-account="$SA_EMAIL"
```
Print the two values you need to copy, then delete the temporary file:
```bash
node -e "const k = require('/tmp/dc-cf-key.json'); console.log('GCP_SERVICE_ACCOUNT_EMAIL=' + k.client_email); console.log('GCP_SERVICE_ACCOUNT_PRIVATE_KEY=' + JSON.stringify(k.private_key));"
rm -f /tmp/dc-cf-key.json
```
*(Never commit this key to GitHub or put it in any `VITE_*` variable.)*

### 2. Add Encrypted Secrets in Cloudflare Pages
In **Cloudflare Dashboard → Workers & Pages → `digital-control-admin-console` → Settings → Environment variables** (Production):
1. Add **`GCP_SERVICE_ACCOUNT_EMAIL`** (Secret/Encrypted) → paste the `client_email` value.
2. Add **`GCP_SERVICE_ACCOUNT_PRIVATE_KEY`** (Secret/Encrypted) → paste the `private_key` value (either with `\n` escapes or multi-line PEM — both work).
3. *(Optional)* If you attach a custom domain, add **`ALLOWED_ORIGINS`** = `https://your-custom-domain.com`. Same-origin requests from `digital-control-admin-console.pages.dev` are always allowed automatically.
4. Push to GitHub (or click **Retry deployment** in Cloudflare Pages) so the new Functions and secrets are active.

---

## Part B2 (Optional Alternative) — Admin Cloud Functions CI/CD (Firebase Blaze)

The repository includes:
- Root `firebase.json` targeting the named Firestore database (`ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`) and **only** the isolated `functions-admin` codebase (`"codebase": "admin"`, `"runtime": "nodejs22"`). It intentionally does **not** define or touch the original Android `functions/` (`default`) codebase.
- `.github/workflows/deploy-admin.yml`, a **manual-only** (`workflow_dispatch`) workflow that installs dependencies with `npm ci`, compiles `functions-admin/lib/index.js`, verifies all 9 callable exports, authenticates via **Google Workload Identity Federation** (no stored JSON keys), and deploys **only** `functions:admin` to project `gen-lang-client-0268692725` (`europe-west2`).
- This workflow never deploys default/community functions, never publishes Firestore rules, and never runs the Owner bootstrap script.

### 1. Required Google Cloud APIs
Enable these APIs in project `gen-lang-client-0268692725` (Google Cloud Console or Cloud Shell):
```bash
gcloud services enable \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  cloudfunctions.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  run.googleapis.com \
  eventarc.googleapis.com \
  firebase.googleapis.com \
  --project=gen-lang-client-0268692725
```

### 2. Workload Identity Federation Setup
Run once in Google Cloud Shell (replace `<GITHUB_ORG>` and `<GITHUB_REPO>` with your exact repository owner and name, e.g. `elishawangana-boop` and `digital-control-admin-console-`):
```bash
PROJECT_ID="gen-lang-client-0268692725"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
POOL_ID="github-actions-pool"
PROVIDER_ID="github-provider"
SA_NAME="dc-admin-deployer"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
REPO="<GITHUB_ORG>/<GITHUB_REPO>"

# Create a dedicated deployer service account (no JSON keys created)
gcloud iam service-accounts create "$SA_NAME" \
  --project="$PROJECT_ID" \
  --display-name="Digital Control Admin Functions Deployer"

# Create Workload Identity Pool and OIDC Provider for GitHub Actions
gcloud iam workload-identity-pools create "$POOL_ID" \
  --project="$PROJECT_ID" \
  --location="global" \
  --display-name="GitHub Actions Pool"

gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" \
  --project="$PROJECT_ID" \
  --location="global" \
  --workload-identity-pool="$POOL_ID" \
  --display-name="GitHub OIDC Provider" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.actor=assertion.actor,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository == '${REPO}'" \
  --issuer-uri="https://token.actions.githubusercontent.com"

# Allow ONLY this GitHub repository (main branch) to impersonate the service account
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
  --project="$PROJECT_ID" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.repository/${REPO}"

# Print the exact values to copy into GitHub repository variables
echo "GCP_WORKLOAD_IDENTITY_PROVIDER=projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/providers/${PROVIDER_ID}"
echo "GCP_DEPLOY_SERVICE_ACCOUNT=${SA_EMAIL}"
```
*(Optional hardening: restrict `--attribute-condition` further to `assertion.repository == '${REPO}' && assertion.ref == 'refs/heads/main'` so only runs from `main` can authenticate.)*

### 3. Required Service Account Permissions (Least Privilege)
Grant the following IAM roles to `dc-admin-deployer@gen-lang-client-0268692725.iam.gserviceaccount.com` for deploying Cloud Functions v2 (do **not** grant `roles/owner` or `roles/editor`):
```bash
PROJECT_ID="gen-lang-client-0268692725"
SA_EMAIL="dc-admin-deployer@${PROJECT_ID}.iam.gserviceaccount.com"

for ROLE in \
  roles/cloudfunctions.developer \
  roles/cloudbuild.builds.editor \
  roles/artifactregistry.writer \
  roles/run.admin \
  roles/iam.serviceAccountUser \
  roles/serviceusage.serviceUsageConsumer \
  roles/firebase.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:${SA_EMAIL}" \
    --role="$ROLE"
done
```
*(If Cloud Functions v2 deployment reports a missing runtime service account permission, scope `roles/iam.serviceAccountUser` specifically to the default compute/App Engine runtime service account instead of project-wide.)*

### 4. GitHub Repository Configuration
1. Open your GitHub repository → **Settings → Actions → General**.
2. Set **Workflow permissions** to **Read repository contents and packages permissions** (the workflow elevates only `id-token: write` for OIDC).
3. *(Recommended)* Create a **GitHub Environment** or enable branch protection on `main` so only authorized maintainers can trigger `workflow_dispatch`.

### 5. Required GitHub Variables (No Secrets Required)
Under **Settings → Secrets and variables → Actions → Variables** (non-secret identifiers for Workload Identity Federation — **never** upload a service-account JSON key):
| Variable Name | Value |
|---|---|
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github-actions-pool/providers/github-provider` |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `dc-admin-deployer@gen-lang-client-0268692725.iam.gserviceaccount.com` |

No GitHub **secrets** (API keys, passwords, private keys, or tokens) are required by this workflow.

### 6. Run the Manual GitHub Actions Deployment
1. Push `firebase.json` and `.github/workflows/deploy-admin.yml` (along with `functions-admin/`) to your GitHub repository's `main` branch.
2. Go to **GitHub → Actions → Deploy Admin Cloud Functions**.
3. Click **Run workflow** → choose branch `main` → click **Run workflow**.
4. The workflow fails safely if either WIF variable is missing, `npm ci` fails, TypeScript compilation fails, any of the 9 callable exports is missing, OIDC auth fails, or `getAdminProfile` still returns HTTP `404`.

*(Note: This workflow uses `firebase deploy --only functions:admin` without `--force`, so it will never silently delete functions.)*

### 7. Verify Deployed Admin Functions
After the workflow completes:
1. Check the unauthenticated endpoint probe (must **not** return HTTP `404`; expect `401`/`403` JSON error without an auth token):
   ```bash
   curl -i -X POST -H "Content-Type: application/json" -d '{"data":{}}' \
     https://europe-west2-gen-lang-client-0268692725.cloudfunctions.net/getAdminProfile
   ```
2. In **Firebase Console → Functions**, confirm all **9** `admin` functions exist in `europe-west2` on Node.js 22:
   `getAdminProfile`, `createSupportAdministrator`, `updateAdministratorPermissions`, `deactivateAdministrator`, `revokeAdministratorAccess`, `createSupportCase`, `updateSupportCase`, `updateRemoteConfiguration`, `sendAdminNotification`.
3. Confirm the **4 existing community notification triggers** remain active and untouched:
   `onCommunityPostCreated`, `onCommunityAnnouncementCreated`, `onCommunityCommentCreated`, `onCommunityLikeCreated`.

---

## Part C — Firestore Rules Testing & Separate Manual Publish

Firestore rules are intentionally **excluded** from the GitHub Actions workflow.

1. **Back up live rules first**: Copy the currently published rules from **Firebase Console → Firestore Database → `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98` → Rules**.
2. **Test `PROPOSED_MERGED_firestore.rules` locally or in Google Cloud Shell** (requires Java 11+):
   ```bash
   firebase emulators:start --only firestore --project gen-lang-client-0268692725
   ```
   Verify:
   - Unauthenticated, unverified, regular user, legacy `admin: true`, Support Admin, and Owner access matrices across all 6 admin collections (`/systemLocks`, `/admins`, `/adminAuditLogs`, `/supportCases`, `/appConfiguration`, `/notificationHistory`).
   - All client writes (`create`, `update`, `delete`) are denied on every admin collection, and all reads/writes are denied on `/systemLocks`.
   - Existing Android collections (`/users`, `/communityNicknames`, `/libraryArticles`, `/communityPosts`, `/likes`, `/comments`, `/communityReports`, `/communityNotifications`) preserve their exact production behavior.
3. **Publish ONLY after Emulator tests pass** (verify `firebase.json` specifies `"database": "ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98"`):
   ```bash
   firebase deploy --only firestore:rules --project gen-lang-client-0268692725
   ```

---

## Part D — Safe One-Time Owner Bootstrap (Never Run in CI/CD)

Run strictly from your authenticated **Google Cloud Shell** (with Application Default Credentials) **after** `functions:admin` and `PROPOSED_MERGED_firestore.rules` are live:

1. **Read-only Firebase Auth verification first** (zero Firestore access, zero writes; prints UID/email match, `emailVerified`, `disabled`, linked providers, and whether legacy `admin: true` is present):
   ```bash
   npm --prefix functions-admin ci && npm --prefix functions-admin run build
   GOOGLE_CLOUD_PROJECT="gen-lang-client-0268692725" \
   FIRESTORE_DATABASE_ID="ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98" \
   OWNER_EMAIL="<your-verified-owner-email>" \
   OWNER_UID="<your-firebase-auth-uid>" \
   npm --prefix functions-admin run verify:owner
   ```
2. **Dry-run second** (no writes; also validates singleton lock and absence of existing Owner/target/audit docs):
   ```bash
   GOOGLE_CLOUD_PROJECT="gen-lang-client-0268692725" \
   FIRESTORE_DATABASE_ID="ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98" \
   OWNER_EMAIL="<your-verified-owner-email>" \
   OWNER_UID="<your-firebase-auth-uid>" \
   npm --prefix functions-admin run bootstrap:owner:dry-run
   ```
3. **Execute exactly once** (only after dry-run passes and matches your intended account):
   ```bash
   GOOGLE_CLOUD_PROJECT="gen-lang-client-0268692725" \
   FIRESTORE_DATABASE_ID="ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98" \
   OWNER_EMAIL="<your-verified-owner-email>" \
   OWNER_UID="<your-firebase-auth-uid>" \
   CONFIRM_BOOTSTRAP=YES \
   npm --prefix functions-admin run bootstrap:owner
   ```
4. **Verify live sign-in**:
   - Confirm `/admins/<uid>`, `/systemLocks/owner_bootstrap`, and `/adminAuditLogs/bootstrap_<uid>` exist in database `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`.
   - Confirm the Owner account did **not** receive the legacy `admin: true` custom claim.
   - Sign in at `https://digital-control-admin-console.pages.dev/` and verify `getAdminProfile` grants all 10 Owner permissions.
   - Test creating a Support Administrator and confirming least-privilege restrictions and audit log entries.
