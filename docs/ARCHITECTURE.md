# Architecture

## Stack
- **Frontend**: React 19, TypeScript, Vite, React Router, Tailwind CSS v4, Recharts, Lucide icons
- **Hosting**: Cloudflare Pages (static SPA bundle with `public/_redirects`)
- **Backend & Identity**: Firebase Authentication (Google), Cloud Firestore (named DB), Cloud Functions v2 (`europe-west2`)

## Directory Layout
```text
src/
  components/
    auth/LoginView.tsx          # Google sign-in + verification/inactive/unauthorized states
    brand/BrandLogo.tsx         # Digital Control geometric SVG mark
    layout/AppLayout.tsx        # Collapsible sidebar, mobile drawer, top bar
    ui/Primitives.tsx           # Reusable cards, buttons, status labels, dialogs, error boundary
  config/constants.ts           # Identity, preserved triggers, permissions, feature inventory
  context/AuthContext.tsx       # Firebase auth listener + backend admin verification
  lib/
    firebase.ts                 # Named Firestore DB + Functions v2 initialization & probe
    adminApi.ts                 # Safe Firestore queries + callable function wrappers
    utils.ts                    # Date formatting, ID shortening, formula-safe CSV export
  pages/                        # All 11 permission-gated console sections
  types/admin.ts                # Strict TypeScript domain models
functions-admin/index.ts        # Additive Cloud Functions v2 reference (preserves existing triggers)
DRAFT_firestore.rules           # Draft rules for NEW admin collections only (not deployed)
firebase-blueprint.json         # Intermediate Representation schema blueprint
security_spec.md                # Invariants & negative security test payloads
```

## Design Principles
- **Zero fabricated statistics**: Every metric reflects live Firebase reads or displays an explicit `Unavailable`, `No data`, `Not configured`, or `Local Android` state.
- **Privacy minimization**: PINs, PIN hashes, installed Android app lists, browsing histories, and private habit records are never queried or shown.
- **Separation of authority**: Frontend navigation checks only improve UX; real enforcement lives in backend Cloud Functions v2 and Firestore security rules.
