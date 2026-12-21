# Firebase Integration

## Existing Project Binding
| Setting | Value |
| --- | --- |
| Project ID | `gen-lang-client-0268692725` |
| Web App Name | `Digital Control Admin` |
| Named Firestore Database ID | `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98` |
| Functions Region | `europe-west2` |
| Runtime | Node.js 22 (Functions v2) |

The SDK explicitly initializes `getFirestore(app, FIRESTORE_DATABASE_ID)` so the console never falls back to `(default)`.

## Preserved Existing Cloud Functions
Never rename, remove, or overwrite these four triggers in your existing `functions/index.js`:
- `onCommunityPostCreated`
- `onCommunityAnnouncementCreated`
- `onCommunityCommentCreated`
- `onCommunityLikeCreated`

## Proposed Additive Collections
Subject to security review before rule deployment:
- `/admins/{adminUid}`
- `/adminAuditLogs/{eventId}`
- `/supportCases/{caseId}`
- `/appConfiguration/{configKey}`
- `/notificationHistory/{notificationId}`

## Migration Guidance
1. Inspect existing Android `firestore.rules` and `functions/index.js` side-by-side with `DRAFT_firestore.rules` and `functions-admin/index.ts`.
2. Merge rules additively without altering existing user/community/report/notification rules.
3. Do NOT deploy rules or functions automatically without explicit review and approval.
