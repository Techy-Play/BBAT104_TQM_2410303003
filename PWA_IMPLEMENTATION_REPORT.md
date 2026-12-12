# StockFlow PWA & Branding Implementation Report

**Project:** StockFlow – Intelligent Inventory & Operations Management System  
**Course:** BBAT104 – Fundamentals of Total Quality Management (Amrapali University)  
**Branch:** `feat/ui-modernization`  

---

## 1. Files Created or Modified

### Branding, Icons & Manifest Assets
- `public/brand/stockflow-logo.png` — Primary StockFlow logo supplied by project owner
- `public/brand/stockflow-mark.png` — Cropped square symbol mark (`512x512`) used cleanly in dark UI surfaces
- `public/icons/icon-192.png` — `192x192` standard PWA icon
- `public/icons/icon-512.png` — `512x512` standard PWA icon
- `public/icons/icon-maskable-512.png` — `512x512` maskable icon with inner safe-zone padding
- `public/icons/apple-touch-icon.png` — `180x180` iOS home-screen touch icon
- `public/favicon.ico` — Multi-resolution (`16x16`, `32x32`, `48x48`) favicon
- `public/manifest.webmanifest` — Web App Manifest (`standalone`, `#090909`, shortcuts)

### App Router, Security Headers & Login (`login-05`)
- `src/app/layout.tsx` — Root `Metadata` + `Viewport` linking manifest, favicons, Apple web app capability, and `#090909` theme color
- `src/app/(dashboard)/dashboard/page.tsx` — Entry route cleanly redirecting `/dashboard` manifest `start_url` to `/`
- `src/app/offline/page.tsx` — Branded static offline fallback page with retry control and ledger-integrity notice
- `src/app/(auth)/login/page.tsx` — Displays multi-role academic demo accounts cleanly in local/Preview (`VERCEL_ENV !== "production"`)
- `src/components/login-form.tsx` — Redesigned with shadcn `login-05` (`Field`, `Input`, `Button`, `FieldSeparator`), StockFlow emblem, Auth.js session sign-in, visitor install trigger, and 4-role quick-fill demo table
- `src/components/ui/field.tsx`, `input.tsx`, `label.tsx`, `components.json` — Installed via `npx shadcn@latest add login-05`
- `src/middleware.ts` — Excludes `/manifest.webmanifest`, `/sw.js`, `/offline`, `/icons/*`, `/brand/*`, and `/favicon.ico` from auth redirects
- `src/lib/security-headers.ts` — Adds `worker-src 'self'` and `manifest-src 'self'` to strict CSP
- `next.config.ts` — Adds `Cache-Control: no-cache, no-store, must-revalidate` + `Service-Worker-Allowed: /` on `/sw.js` and `application/manifest+json` on `/manifest.webmanifest`

### Service Worker, Install UX & Connectivity
- `public/sw.js` — Versioned cache Service Worker (`stockflow-static-v1`) with strict security exclusions
- `src/lib/pwa.ts` — Pure helper predicates (`isStaticPwaAssetPath`, `detectPwaPlatform`, `isStandaloneDisplayMode`)
- `src/components/pwa-provider.tsx` — Registers `/sw.js`, handles update activation (`SKIP_WAITING`), captures `beforeinstallprompt` & `appinstalled`, monitors `online`/`offline`/`reconnecting`, and renders accessible iOS/browser installation dialog
- `src/components/pwa-controls.tsx` — `<InstallPwaButton />`, `<ConnectivityBadge />`, and `<PwaWorkspaceBanners />`
- `src/components/providers.tsx`, `src/components/app-shell.tsx`, `src/components/ui/loading.tsx` — Branded logo/loader integration, connectivity pill/banners, and offline action disabling inside `<LoadingButton>`
- `tests/milestone8-pwa.test.ts` — Automated unit tests covering manifest, icons, SW caching exclusions, platform detection, CSP, and `login-05` rendering
- `README.md` — Updated project docs with PWA architecture, install instructions, and test counts

---

## 2. Dependencies Added

Added via `npx shadcn@latest add login-05 --yes`:
- `radix-ui` (`^1.8.4`) — Used by `src/components/ui/label.tsx`
- `cn` (`^0.5.2`) — Pulled by registry block (UI primitives updated to import `@/lib/utils` cleanly)

*(No heavy runtime service-worker bundler plugin was added because a concise, audited `public/sw.js` avoids Next.js 15 webpack plugin incompatibility while enforcing explicit non-caching rules on authenticated routes and API endpoints.)*

---

## 3. Manifest Configuration (`public/manifest.webmanifest`)

- **Name:** `StockFlow – Inventory & Operations Management`
- **Short name:** `StockFlow`
- **Description:** `Intelligent Inventory and Operations Management System`
- **Start URL:** `/dashboard` (served via protected `src/app/(dashboard)/dashboard/page.tsx` redirecting to `/`)
- **Scope:** `/`
- **Display & Orientation:** `standalone` / `any`
- **Theme & Background Color:** `#090909`
- **Icons:** `/icons/icon-192.png` (`any`), `/icons/icon-512.png` (`any`), `/icons/icon-maskable-512.png` (`maskable`)
- **Shortcuts:** `Dashboard` (`/dashboard`), `Products` (`/products`), `Search` (`/products?focus=search`)

---

## 4. Service Worker Strategy (`public/sw.js`)

1. **Install & Precache:** Precaches `/offline`, `/manifest.webmanifest`, `/favicon.ico`, `/brand/stockflow-mark.png`, and `/icons/*` into `stockflow-static-v1`, then invokes `self.skipWaiting()`.
2. **Activate & Obsolete Cache Cleanup:** Deletes every prior `stockflow-static-*` cache key that does not match `CACHE_NAME` and calls `self.clients.claim()`.
3. **Update Message:** Listens for `{ type: "SKIP_WAITING" }` so users clicking **Reload Update** activate pending updates cleanly.
4. **Fetch Strategy:**
   - Non-`GET` and cross-origin requests bypass the Service Worker immediately.
   - `/api/*`, `/_next/data/*`, `?_rsc=` React Server Component flight requests, and `RSC`-header requests bypass caching strictly.
   - Document navigations (`mode === "navigate"`) use **network-first without storing HTML** in CacheStorage and fall back cleanly to `/offline` when disconnected.
   - Static immutable assets (`/_next/static/*`, `/icons/*`, `/brand/*`, `/manifest.webmanifest`, `/favicon.ico`) use cache-first backed by `stockflow-static-v1`.

---

## 5. Browser Installation Behavior

- **Chromium Desktop (Chrome / Edge) & Android Chrome:** `PwaProvider` captures `beforeinstallprompt`, prevents the unstyled default mini-infobar, and enables `Install StockFlow` buttons in the sidebar footer, dismissible top workspace banner (only when eligible), and login form (`Desktop & Mobile App`). Clicking invokes `deferred.prompt()` and handles `accepted` or `dismissed` outcomes without storing sensitive data.
- **Already-Installed State:** `appinstalled` and `(display-mode: standalone)` / `navigator.standalone` listeners mark `isInstalled = true`, suppress duplicate banners/login prompts, and replace the sidebar install button with an `Installed App` indicator.
- **iOS / iPadOS Safari & Unsupported Browsers:** `detectPwaPlatform` detects non-standalone iOS Safari and offers `Install on iPhone / iPad`, opening clear **Share → Add to Home Screen** instructions rather than a non-functional button.

---

## 6. Offline Behavior

- `ConnectivityBadge` and `PwaWorkspaceBanners` transition cleanly between `Online`, `Offline`, and `Reconnecting` (verifying `/api/health` on `online` events before clearing the warning state).
- Offline mode clearly informs users that cached shell assets remain available while live stock balances, material issues/returns, GRNs, transfers, approvals, and reports are unavailable.
- `<LoadingButton>` automatically disables server-bound mutation actions whenever `connectivity === "offline"` (except explicitly marked UI controls such as `Sign Out` with `allowOffline`).

---

## 7. Security Considerations

- Zero caching of `/api/*`, session endpoints, financial valuations, stock ledgers, or authenticated SSR/RSC HTML payloads.
- Zero offline write queuing or optimistic fake transaction confirmations—PostgreSQL row locks, idempotency keys, and server-side RBAC remain authoritative.
- `/sw.js` served strictly over same-origin CSP (`worker-src 'self'`, `manifest-src 'self'`) with `Cache-Control: no-cache, no-store, must-revalidate`.
- Academic demo credentials remain hard-blocked when `VERCEL_ENV === "production"` (`src/app/(auth)/login/page.tsx` and `src/lib/demo-accounts.ts`).

---

## 8. Test & Verification Results

All checks ran cleanly on the built `feat/ui-modernization` codebase:

| Check | Result | Scope / Evidence |
| :--- | :--- | :--- |
| `npm run typecheck` | **PASS** (0 errors) | Full TypeScript strict check |
| `npm run lint` | **PASS** (0 warnings/errors) | Next.js ESLint suite |
| `npm run test:unit` | **PASS** (`34/34` tests across `7/7` files, `0` skipped) | Includes `tests/milestone8-pwa.test.ts` (`6` tests) |
| `npm run test:integration` | **PASS** (`30/30` tests across `6/6` files, `0` skipped) | Executed against live Neon PostgreSQL |
| `npm run build` | **PASS** (`29/29` routes/static pages) | Confirmed `/dashboard` (`ƒ`) and `/offline` (`○`) built cleanly |
| Local Production HTTP Probe (`next start -p 3019`) | **PASS** | Verified `HTTP 200` on `/manifest.webmanifest` (`application/manifest+json`), `/sw.js` (`Service-Worker-Allowed: /`, `no-cache`), `/offline`, `/login` (with `Welcome to StockFlow` & demo table), `/favicon.ico`, all `/icons/*`, `/brand/*`, and `HTTP 307` on unauthenticated `/dashboard` |

---

## 9. Remaining Limitations

- **Interactive Browser DevTools / Lighthouse & Physical Device Install Checks:** Real Chromium `beforeinstallprompt` acceptance, Chrome DevTools Application → Service Workers/Manifest live inspection, Lighthouse PWA scoring, and physical iOS Safari **Add to Home Screen** standalone launch were **not run interactively** in this pass (following user instruction to conserve time/cost and because `beforeinstallprompt` / iOS standalone UX require an active graphical Chromium/iOS session, ideally over the HTTPS Vercel Preview deployment).
- **Pre-existing/UI Work Already Committed Separately:** Prior M7.7 hardening and monochrome UI modernization edits on `feat/ui-modernization` were committed in clean logical commits (`0845e6d`–`845b94f`) before adding StockFlow branding (`3a8131a`), `login-05` (`090e530`), and PWA implementation commits (`38d99cb`–`083c572`).
