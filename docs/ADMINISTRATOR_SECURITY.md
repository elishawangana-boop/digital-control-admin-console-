# Administrator Security & RBAC

## Role Hierarchy
Digital Control supports **exactly two** administrator roles:

1. **Owner Administrator (`owner`)** — singleton trusted owner holding all permissions:
   `dashboard.view`, `users.view`, `analytics.view`, `diagnostics.view`, `support.manage`, `subscriptions.view`, `configuration.manage`, `notifications.manage`, `administrators.manage`, `audit.view`.
2. **Support Administrator (`support`)** — least-privilege role defaulting strictly to:
   `dashboard.view`, `diagnostics.view`, `support.manage`.

## Legacy Custom Claim Boundary
The existing Android application relies on the custom claim `admin: true` inside existing Firestore security rules.
- **Do NOT assign `admin: true` to Support Administrators.**
- Manage Console access through the server-controlled `/admins/{uid}` registry and backend callable verification.

## Owner Provisioning (Server-Side Only)
There is no public Owner registration form and the Owner role is never hardcoded into frontend code. Provision the single Owner document directly from the Firebase Console or a trusted Node.js Admin SDK script targeting the named database:

- Collection: `admins`
- Document ID: `<Owner Firebase Auth UID>`
- Fields:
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
  ]
}
```
Include `createdAt` and `updatedAt` server timestamps.

## Enforcement Notes
- Every mutation against `/admins`, `/adminAuditLogs`, `/appConfiguration`, and `/notificationHistory` must run through reviewed Cloud Functions v2.
- Review `DRAFT_firestore.rules` and `security_spec.md` before merging anything into production rules.
