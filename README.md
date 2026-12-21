# Digital Control — Admin Console

Production-oriented React + TypeScript + Vite administration platform for the **Digital Control** Android digital-wellbeing application by **EW Digital Labs** (*Technology designed to make a difference.*).

## Connected Infrastructure
- **Firebase Project**: `gen-lang-client-0268692725`
- **Firebase Web App**: `Digital Control Admin`
- **Named Firestore Database**: `ai-studio-android-digitalc-8d80bff7-a541-4ef4-a64b-35fcd5a02b98`
- **Cloud Functions Region**: `europe-west2` (Node.js 22, Functions v2)
- **Android Application ID**: `com.aistudio.digitalcontrol.xkqzmp`

## Local Development

```bash
npm install
cp .env.example .env.local
# Populate VITE_FIREBASE_* values with your public Firebase Web App config
npm run dev
```

## Production Build (Cloudflare Pages)

```bash
npm run lint
npm run build
```

- **Build command**: `npm run build`
- **Output directory**: `dist`
- **SPA fallback**: `public/_redirects` (`/* /index.html 200`)

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Administrator Security & RBAC](docs/ADMINISTRATOR_SECURITY.md)
- [Firebase Integration](docs/FIREBASE_INTEGRATION.md)
- [Cloudflare Pages Deployment](docs/DEPLOYMENT.md)
- [Administrator Guide](docs/ADMIN_GUIDE.md)
- [Security Specification](security_spec.md)
