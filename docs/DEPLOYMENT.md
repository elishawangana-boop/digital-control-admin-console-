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
