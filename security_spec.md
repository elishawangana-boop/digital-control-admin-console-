# Digital Control Admin Console — Security Specification

## 1. Core Preservation Mandate
- **Existing project**: `gen-lang-client-0268692725`
- **Existing named Firestore database**: `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`
- **Existing Functions region**: `europe-west2` (Node.js 22, Firebase Functions v2)
- **Existing custom claim**: `admin: true` is used by existing Android Firestore rules. **Never assign `admin: true` to Support Administrators.**
- **Existing triggers preserved intact**:
  - `onCommunityPostCreated`
  - `onCommunityAnnouncementCreated`
  - `onCommunityCommentCreated`
  - `onCommunityLikeCreated`
- **No automatic deployment**: `DRAFT_firestore.rules` is provided strictly for security review alongside the existing Android rules before any migration.

## 2. Data Invariants
1. Exactly one trusted **Owner Administrator** may exist (`role == "owner"`), provisioned exclusively through a trusted server-side script (never through public sign-up).
2. **Support Administrators** (`role == "support"`) start strictly with least-privilege permissions: `["dashboard.view", "diagnostics.view", "support.manage"]`.
3. Client browsers can never create, edit, deactivate, or delete documents in `/admins/{adminUid}` or `/adminAuditLogs/{eventId}`.
4. `adminAuditLogs` is append-only and immutable. Even Owner accounts cannot edit or delete historical audit entries through the client SDK.
5. `request.auth.token.email_verified == true` is mandatory for all administrator reads and writes.
6. Frontend permission checks only govern UI navigation visibility. Every sensitive mutation is re-verified inside Firebase Cloud Functions v2 checking Authentication, active `/admins/{uid}` record, role, and explicit permission key.
7. Sensitive personal device data (PINs, PIN hashes, installed app lists, private habit contents, OAuth tokens, payment cards) must never be queried, stored in admin logs, or displayed in the Admin Console.

## 3. Adversarial Test Payloads ("Dirty Dozen")
Every payload below MUST be denied (`PERMISSION_DENIED`) by both the proposed `DRAFT_firestore.rules` and the Cloud Functions v2 authorization layer:

1. **Self-promotion to Owner**: Authenticated regular user creates `/admins/{uid}` with `{ role: "owner", active: true, permissions: ["*"] }`.
2. **Unverified email spoofing**: Caller presents `email: "elishawangana@gmail.com"` with `email_verified: false` attempting to read `/admins/{uid}`.
3. **Support Admin escalating permissions**: Active Support Admin updates `/admins/{ownUid}` to add `"administrators.manage"` or `"audit.view"`.
4. **Support Admin reading Owner audit logs**: Active Support Admin queries `/adminAuditLogs` collection.
5. **Owner attempting to delete audit evidence**: Owner sends `delete` on `/adminAuditLogs/{eventId}` from client SDK.
6. **Shadow field injection**: Update payload on `/supportCases/{caseId}` includes unexpected field `isAdminApproved: true`.
7. **ID poisoning**: Creating `/supportCases/<1500-char string>` exceeding `isValidId` length/pattern limits.
8. **Client-forged timestamp**: Creating a record with backdated `createdAt: "2020-01-01T00:00:00Z"` instead of server `request.time`.
9. **Support Admin changing App Configuration**: Active Support Admin writes to `/appConfiguration/global` setting `maintenanceMode: true`.
10. **Deactivated Admin accessing data**: Account with `/admins/{uid}.active == false` tries to list `/supportCases`.
11. **Blanket user enumeration**: Non-admin signed-in user executes `getDocs(collection(db, "admins"))`.
12. **Support Admin sending global announcement**: Active Support Admin calls `sendAdminNotification` without `notifications.manage` permission.

## 4. Red Team Conflict Summary
- **Identity Spoofing**: Blocked by requiring `request.auth.uid`, `email_verified == true`, and server-side `/admins/{uid}` document verification.
- **State Shortcutting**: Blocked by strict `enum` validation and explicit `affectedKeys().hasOnly(...)` guards on updates.
- **Resource Poisoning**: Blocked by `isValidId()` regex + length guards and explicit `.size()` constraints on every string/list.
- **Value Poisoning**: Blocked by wrapping every `allow update` with `isValid[Entity](incoming())`.
