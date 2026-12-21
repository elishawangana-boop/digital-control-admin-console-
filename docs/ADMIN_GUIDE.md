# Administrator Guide

## Signing In
1. Open the Digital Control Admin Console URL.
2. Select **Continue with Google** using your verified administrator account.
3. If your account is not yet registered in `/admins/{uid}`, copy your displayed Firebase UID and follow `docs/ADMINISTRATOR_SECURITY.md` to provision the account server-side.

## Role Responsibilities
- **Owner Administrator**: Full access across Overview, Users, Analytics, Diagnostics, Support Centre, Subscriptions, App Configuration, Notifications, Administrators, Audit Logs, and Settings.
- **Support Administrator**: Scoped access strictly to Overview, Diagnostics, Support Centre, and Settings.

## Data Honesty Indicators
- **Live / Operational**: Retrieved directly from the named Firestore database.
- **No data**: Collection queried successfully with 0 documents currently present.
- **Awaiting backend**: Proposed Cloud Function or collection has not yet been deployed or authorized.
- **Local Android**: Feature runs strictly on the user's Android device (app blocking, website rules, focus sessions) and is not remotely controllable by design.
