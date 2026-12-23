# Administrator Security & RBAC

## Role Hierarchy
Digital Control supports **exactly two** administrator roles:

1. **Owner Administrator (`owner`)** — singleton trusted owner holding all 10 permissions:
   `dashboard.view`, `users.view`, `analytics.view`, `diagnostics.view`, `support.manage`, `subscriptions.view`, `configuration.manage`, `notifications.manage`, `administrators.manage`, `audit.view`.
2. **Support Administrator (`support`)** — least-privilege role defaulting strictly to:
   `dashboard.view`, `diagnostics.view`, `support.manage`.

## Legacy Custom Claim Boundary
The existing Android application relies on the custom claim `admin: true` inside existing Firestore security rules.
- **Do NOT assign `admin: true` to Support Administrators.**
- Manage Console access through the server-controlled `/admins/{uid}` registry and backend callable verification.

## Owner Provisioning (Server-Side Only)
There is no public Owner registration form and the Owner role/email/UID are never hardcoded into frontend code. Provision the single Owner atomically via `functions-admin/src/bootstrapOwner.ts` targeting the named database:

- Project ID: `gen-lang-client-0268692725`
- Database ID: `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`
- Region: `europe-west2`

The bootstrap transaction atomically creates three documents using `tx.create()` (refuses to overwrite anything):

1. **Singleton lock**: `/systemLocks/owner_bootstrap` (server-only; client reads/writes denied)
2. **Owner record**: `/admins/<Owner Firebase Auth UID>`
   ```json
   {
     "uid": "<Owner Firebase Auth UID>",
     "email": "<verified-owner-email>",
     "displayName": "Owner Administrator",
     "role": "owner",
     "active": true,
     "permissions": [
       "dashboard.view",
       "users.view",
       "analytics.view",
       "diagnostics.view",
       "support.manage",
       "subscriptions.view",
       "configuration.manage",
       "notifications.manage",
       "administrators.manage",
       "audit.view"
     ],
     "createdBy": "system_bootstrap"
   }
   ```
   Plus `createdAt` and `updatedAt` Firestore server timestamps.
3. **Immutable audit entry**: `/adminAuditLogs/bootstrap_<Owner Firebase Auth UID>`

### Required Execution Order (Verify → Dry-Run → Execute Once)
1. **Read-only Firebase Auth verification only** (zero Firestore access, zero writes):
   ```bash
   OWNER_EMAIL="<verified-owner-email>" OWNER_UID="<firebase-auth-uid>" npm run verify:owner
   ```
2. **Auth + Firestore dry-run** (validates lock, absence of existing Owner/target/audit docs; writes nothing):
   ```bash
   OWNER_EMAIL="<verified-owner-email>" OWNER_UID="<firebase-auth-uid>" OWNER_NAME="EW Digital Labs" npm run bootstrap:owner:dry-run
   ```
3. **Execute once only after both checks pass**:
   ```bash
   OWNER_EMAIL="<verified-owner-email>" OWNER_UID="<firebase-auth-uid>" OWNER_NAME="EW Digital Labs" CONFIRM_BOOTSTRAP=YES npm run bootstrap:owner
   ```
*(Passing both `DRY_RUN=true` and `CONFIRM_BOOTSTRAP=YES` is rejected. Omitting `OWNER_UID` or passing a mismatched `FIRESTORE_DATABASE_ID` aborts immediately.)*

*(If creating the Owner record manually in Firebase Console as a fallback, create all three documents above in the named database and never set `admin: true` on Support accounts.)*

## Enforcement Notes
- Every mutation against `/admins`, `/adminAuditLogs`, `/supportCases`, `/appConfiguration`, and `/notificationHistory` must run through reviewed Cloud Functions v2.
- Backend `requireActiveAdmin` verifies authenticated UID, `email_verified == true`, matching `data.uid`, matching `data.email`, valid `role` (`owner` | `support`), `active == true`, and explicit permission key.
- Review `DRAFT_firestore.rules` and `security_spec.md` before merging anything into production rules.
