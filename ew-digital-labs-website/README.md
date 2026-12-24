# EW Digital Labs — Official Website

Modern, minimal single-page corporate website for **EW Digital Labs**, an independent software development studio founded by Elisha Wangana.

This website is **completely separate** from the Digital Control Admin Console and contains zero privileged admin credentials or backend endpoints.

## Project Structure

```
ew-digital-labs-website/
├── functions/api/contact.ts    # Secure Cloudflare Pages contact endpoint
├── public/
│   ├── _routes.json            # Routes only /api/* through Functions
│   ├── favicon.svg             # EW monogram favicon
│   ├── images/                 # Studio & Digital Control product visuals
│   ├── robots.txt
│   └── sitemap.xml
├── src/
│   ├── components/             # Logo, Navbar, Footer, LegalModal, ImageWithFallback
│   ├── config/siteConfig.ts    # Centralized company, service, product & social config
│   ├── sections/               # Hero, About, Services, Products, Portfolio, Contact
│   ├── styles/index.css        # Tailwind v4 + EW Digital Labs official palette
│   ├── App.tsx
│   └── main.tsx
├── index.html                  # SEO, OpenGraph, Twitter Card & Schema.org JSON-LD
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Updating Content

Edit `src/config/siteConfig.ts` to update:
- `contact.publicEmail` once your business email is ready.
- `socialLinks` with your GitHub, LinkedIn, or X profile URLs.
- `products` (e.g., set `destinationUrl` for **Digital Control** once published on Google Play).
- `portfolio` as completed projects ship.

## Deploy Free on Cloudflare Pages

1. Push the contents of this `ew-digital-labs-website/` folder to its **own GitHub repository** (for example: `ew-digital-labs-website`).
2. In Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select the new repository and use these settings:
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Click **Save and Deploy**.

## Enabling the Contact Form (Optional, Free Tier)

Until you connect a delivery provider, the contact form honestly reports that online delivery is not configured yet (no fake "sent" messages).

To turn on real message delivery in **Cloudflare Pages → Settings → Variables and Secrets → Production**:

- **Option A — Email via Resend (free tier):**
  - `RESEND_API_KEY` (secret)
  - `CONTACT_TO_EMAIL` (your receiving inbox)
  - `CONTACT_FROM_EMAIL` (optional, defaults to `EW Digital Labs <onboarding@resend.dev>`)
- **Option B — HTTPS Webhook (e.g. Formspree / Discord / Slack / custom worker):**
  - `CONTACT_WEBHOOK_URL` (must start with `https://`)

## Local Development

```bash
npm install
npm run dev
```

Verify types and production build:

```bash
npm run lint
npm run build
```
