# Khinkalito — Technical Description

Khinkalito is a delivery site for a single Georgian khinkali restaurant. Customers browse a one-page menu, pick a weight size per product, fill a cart, enter their details, and get redirected to Bank of Georgia's iPay hosted checkout to pay by card. There's no cash option, no customer account, and no order history — payment by card is the only path an order can take. Behind a hidden URL, an admin panel manages products, walks orders through a fulfilment pipeline, issues refunds, and edits most of the site's public copy in both English and Georgian.

## What the system does

The storefront lives at `/en` or `/ka` (locale prefix is always present). It renders products from the database, each with one button per available size — 0.5 kg and 0.8 kg — showing the weight and price in GEL. The cart is React state only, so a page refresh loses it. Checkout collects first name, last name, a Georgian mobile number, and either a free-text address or a pin dropped on a map. The map is two-way: clicking it reverse-geocodes to fill the address field, and typing an address forward-geocodes back onto the map.

Submitting the form creates an Order with status `pending`, calls the bank to create a payment order, and does a full-page redirect to the returned URL. The order id goes into `localStorage` as `lastOrderId`. When the customer comes back to `/[locale]/checkout/ipay/return`, that page polls `/api/orders/status` every two seconds until the webhook has flipped the order to `paid` or `failed`.

The admin panel at `/[locale]/admin` has four tabs: Orders, Products, Payments, Settings. There is no navigation link to it anywhere — the links were deliberately removed from the header and footer, so you reach it by typing the URL.

## Architecture

It's a Next.js App Router app, but almost none of the App Router's server features are used. All three pages carry `"use client"` and load their data by `fetch`ing REST route handlers under `app/api/`. No server components fetch data, no server actions, no ISR, no `generateStaticParams`. The route handlers are the entire server.

Three pages, and they're big: `app/[locale]/page.js` is 986 lines and holds the whole storefront, cart and checkout form. `app/[locale]/admin/page.jsx` is 1960 lines and is the entire admin panel. `app/[locale]/checkout/ipay/return/page.jsx` is 181 lines.

`app/layout.js` is the root (with `lang="en"` hardcoded, loading Geist and Geist Mono via `next/font/google`), and `app/[locale]/layout.js` nests inside it to wrap children in `NextIntlClientProvider`. There is no `app/page.js` — `/` only works because middleware redirects it to a locale.

Only three routes opt into the Node runtime explicitly: `app/api/upload/route.js`, `app/api/images/[id]/route.js`, and `app/api/payments/ipay/webhook/route.js`, all of which need Buffer or crypto.

## Tech stack

Next.js 15.5.20 on React 19.1.0, both pinned exactly rather than with carets. Plain JavaScript throughout — no TypeScript, and `jsconfig.json` only declares the `@/*` path alias. Prisma 6.17.1 talks to PostgreSQL hosted on Supabase. next-intl 4.3.9 handles translation.

Styling is Tailwind CSS v4.1.13 through the PostCSS plugin. There's no `tailwind.config.js` — this is v4's CSS-first setup, driven from `app/globals.css` with `@import "tailwindcss"` and an `@theme inline` block. On top of Tailwind sits a hand-written token set on `:root` (`--primary #f6ad55`, `--secondary #f59e0b`, `--accent #059669`) plus component classes like `.btn-primary`, `.card`, `.input-field`, `.size-option`. Dark mode is deliberately disabled — the `prefers-color-scheme: dark` block just re-asserts the light values.

Maps are `pigeon-maps` 0.21.6 with raw `tile.openstreetmap.org` tiles and Nominatim for geocoding. No API key, no billing. `components/MapPicker.jsx` is the only `next/dynamic` usage in the codebase, loaded with `ssr: false`.

Linting is ESLint 9.35.0 flat config extending `next/core-web-vitals`. No Prettier, no type checking.

## Data model

Seven Prisma models. Bilingual content isn't modelled as columns — it lives in JSONB as `{en, ka}` objects, with every read path tolerating legacy plain strings.

`User` holds admin accounts only: uuid, unique username, `passwordHash`, `role`, `createdAt`. `Product` has uuid, `name Json`, `description Json`, an optional `image` URL string, an `active` flag, and a `sizes` relation. `ProductSize` is `productId` + `sizeKg Float` + `price Int` with a unique constraint on the pair, so size is the price-defining variant key.

`Setting` is `key String @id` / `value Json` and doubles as the CMS. It stores `phone`, `hours`, `address`, `ratingValue`, `heroImage`, `whatsappManagerPhones`, plus bilingual `{en,ka}` blocks for `heroTitle`, `aboutTitle`, `menuDesc`, `workingDays` and friends.

`Order` stores `customer`, `address` (with an optional `{lat,lng}`), and `items` as JSON — a denormalized line snapshot with productId, productName, sizeKg, unitPrice, quantity and lineTotal. `status` is free text with no enum. `Payment` replaced an older `Order.payment` blob and carries gateway ids, amount, `refundedAmount`, card metadata, and the full `gatewayRequest` / `gatewayResponse` / `webhookPayload` JSON, indexed on orderId, status, gateway and createdAt.

`Image` stores uploaded bytes directly in Postgres: filename, mimeType, size, `data Bytes`.

`prisma/schema.prisma` uses a two-URL setup — `POSTGRES_PRISMA_URL` (Supabase pooler, port 6543) and `directUrl = POSTGRES_URL_NON_POOLING` (5432) for migrations. `lib/prisma.js` then flips which one the runtime client actually uses: production takes the pooled URL, development prefers the direct one to avoid pooler issues locally, and caches the client on `global.__prisma__` to survive hot reload.

## API surface

Fifteen route files, all locale-free because the middleware matcher excludes `/api`.

Auth is `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`. Products: `GET /api/products` is public and returns everything with sizes; POST/PUT/DELETE are admin. Settings: `GET /api/settings` returns every row as a flat object, `PUT` is admin-gated. Uploads go to `POST /api/upload` and come back out of `GET /api/images/[id]`. `GET/POST/PUT/DELETE /api/users` exists but has no UI tab.

Orders: `GET /api/orders` (admin, optional comma-separated `?status=`), `POST /api/orders` (public checkout), `PUT /api/orders` (admin status change), and `GET /api/orders/status?id=` which returns only `{id, status}` for polling.

Payments: `GET /api/payments` lists with filters and paging; `POST /api/payments/ipay/sync` reconciles against the bank; `POST /api/payments/ipay/webhook` receives gateway callbacks; `POST /api/payments/refund` does refunds.

The checkout POST never trusts client prices. It re-looks-up each Product and ProductSize and recomputes `lineTotal` and `total` server-side. The Georgian mobile regex `/^\+9955\d{8}$/` from `lib/phone.js` is enforced there too, not just in the browser.

## Payments

`lib/ipay.js` is a hand-written Bank of Georgia client — no SDK. It does OAuth2 `client_credentials` against `IPAY_TOKEN_URL`, trying HTTP Basic first and falling back to credentials-in-body. Every other call brute-forces a list of candidate paths under `IPAY_API_BASE` and advances on 404: create tries three paths, status six, refund ten. A fresh token is fetched on every call — nothing is cached.

The order body sends `external_order_id` (our UUID), `purchase_units` with a basket, `redirect_urls`, and buyer name/phone. The redirect URL is then extracted defensively across five possible response shapes. `next.config.mjs` exists almost entirely to emit `Permissions-Policy: payment=(self "https://payment.bog.ge" "https://pay.google.com")` so the Payment Request API works inside the bank's iframes.

The webhook accepts JSON or form-urlencoded, unwraps BOG's nested `body`, probes nine field names for the order id, and normalizes status by substring matching into paid / failed / refunded / refunded_partially / pending. Signature verification returns true unconditionally when `NODE_ENV !== "production"` or `IPAY_WEBHOOK_INSECURE === "true"`; in production it tries HMAC-SHA256 across four header names, then JWT via JWKS or a PEM, and returns false if nothing is configured.

Refunds are the only step-up auth in the app: the admin must re-enter their password, which is verified against the DB. Guards cover a 7-day window, remaining un-refunded amount, and order status. If the gateway call throws for any reason, the code catches it and switches to "manual mode" — the order is marked `refund_pending` and the admin is told to finish it by hand at businessmanager.bog.ge. No money has moved at that point.

## Messaging

`lib/whatsapp.js` posts to the Facebook Graph API (default `v22.0`) with a Bearer token. It fires only from the webhook, only once the order flips to `paid`, and only if `payment.metadata.whatsappSent` isn't already set. Recipients come from the `whatsappManagerPhones` Setting row at send time, normalized and deduped. If `WHATSAPP_TEMPLATE_NAME` is set it sends a template message followed by a plain-text message with the item list (template params can't contain newlines); otherwise just the plain summary. Sends fan out with `Promise.allSettled` and failures are swallowed so a WhatsApp problem never blocks the webhook's 200.

## Internationalisation

`middleware.js` runs `createMiddleware` with locales `['en','ka']`, defaultLocale `en`, and the matcher `['/((?!api|_next|.*\\..*).*)']`. localePrefix stays at the default, so every page URL carries `/en` or `/ka`. `i18n/request.js` dynamically imports `messages/{locale}.json` with a try/catch fallback to English. Both catalogues are fully parallel with real Georgian translations — the brand renders as ხინკალიტო, the cart as კალათა. `components/LanguageSwitcher.jsx` swaps segment 0 of the pathname and preserves the rest, so it works on admin pages too.

Coverage is uneven, though. On the public page these are hardcoded English: "Size Options:", the Small/Large labels derived from `sizeKg === 0.5`, "kg", and "₾ each". The entire admin Payments tab, the refund modal, and every Settings field label are English despite `admin.payments.*` keys existing in the message files. The iPay return page is English-only.

## Auth

Hand-rolled, no library. `lib/auth.js` is 91 lines using only `node:crypto`. Passwords are stored as `salt:hmac-sha256(password, salt)` — a single HMAC round, not bcrypt or argon2. Sessions are a base64url payload plus an HMAC signature in an `admin_session` httpOnly cookie with a 12-hour TTL, signed with `ADMIN_SECRET`, which falls back to the literal string `"change-me-in-env"`. `requireAdmin()` validates the cookie signature and expiry but never hits the database, so it doesn't check that the user still exists or holds an admin role. There's no CSRF token; SameSite=Lax is the only cross-site protection on admin mutations. `jose` is a dependency but is used only for optional webhook JWT verification, loaded via a lazy `await import`.

## Image handling

`POST /api/upload` takes multipart `file`, whitelists jpeg/jpg/png/webp based on the client-supplied MIME type, caps at 5 MB, sanitizes the filename, writes an `Image` row and returns `{url: "/api/images/<id>"}`. If the insert throws it falls back to writing into `public/images/products/` — which is ephemeral on Vercel and will silently disappear. `GET /api/images/[id]` streams the bytes back with the stored mimeType and `Cache-Control: public, max-age=31536000, immutable`.

There is no `images` block in `next.config.mjs` and no `next/image` import anywhere. The UI uses plain `<img>` tags, so Next's image optimiser is completely bypassed.

## Build and deploy

Scripts: `dev` is `next dev --turbopack`, `build` is `prisma migrate deploy && next build --turbopack`, `vercel-build` is `prisma generate && next build --turbopack`, plus `prisma:seed` and a `postinstall` that runs `prisma generate`. Turbopack handles both dev and production builds. Deployment is Vercel, and the README says to set the build command to `npm run vercel-build`.

Three helper scripts sit outside the build and aren't referenced by package.json: `scripts/create-admin-user.js`, `scripts/dev-seed.js`, `scripts/probe-ipay-token.js`.

## Known rough edges

**Migration ordering breaks a clean deploy.** The directory `prisma/migrations/NEXT_add_payment_table` has no timestamp prefix, and Prisma applies migrations lexicographically — `'N' > '2'`, so it runs last. But `20251028200149_add_payment_last_sync_at` and `20251029000000_add_refunded_amount` both `ALTER TABLE "Payment"` and run first, against a table that doesn't exist yet. Since `build` runs `prisma migrate deploy`, a fresh database fails at build time. The folder needs a timestamp earlier than `20251028200149`.

**`build` and `vercel-build` diverge.** One migrates but never generates; the other generates but never migrates. Whichever command Vercel actually runs determines whether schema changes reach production.

**`POST /api/payments/ipay/create` is dead and would 500.** It writes `Order.payment`, a column dropped by the `NEXT_add_payment_table` migration and absent from the schema. It also divides amounts by 100 while the live path in `POST /api/orders` sends them unscaled — the two paths disagree by 100x on money units, and `Payment.amount`'s schema comment ("minor units") disagrees with what's actually stored.

**The "Check Webhook Status" button calls a route that doesn't exist.** The return page POSTs to `/api/payments/ipay/check-status`; only `create`, `sync`, `webhook` and `refund` exist under `app/api/payments/`. It always 404s and shows the generic error.

**Two status vocabularies share one column.** Admin offers pending → preparing → sent → completed; the payment pipeline writes paid, failed, refunded, refund_pending into the same `Order.status`. Clicking "Preparing" on a paid order erases the record that it was paid.

**Products PUT only writes when `sizes` is present.** In `app/api/products/route.js` the `prisma.product.update` calls are inside `if (Array.isArray(nextData.sizes))`, so a PUT changing only `active`, `image` or the text performs no write — and still returns 200 with the unchanged row.

**`GET /api/products` returns inactive products**, so the Active toggle hides nothing from the storefront. **`GET /api/settings` is unauthenticated** and returns the whole Setting table, including the manager WhatsApp numbers.

**The sync route has a narrower status mapper than the webhook.** It only knows paid/failed/pending, so syncing an order the bank reports as refunded silently rewrites it to "pending". It also walks every pending/paid/failed order with no limit or date window, each triggering a fresh token fetch plus up to six endpoint probes — it will hit serverless timeouts as order volume grows.

**Four dead dependencies.** `@react-google-maps/api`, `react-leaflet` and `date-fns` have zero imports. `leaflet` survives only because `app/globals.css` line 2 imports its stylesheet, a leftover from the picker pigeon-maps replaced. `lib/storage.js` (185 lines) is the pre-Prisma JSON-file datastore and is imported by nothing.

**Small stuff.** The login screen prints the hint "default admin is admin / admin123". The in-page iframe payment modal in `page.js` is unreachable — `paymentUrl` is only ever set to null. `app/api/orders/route.js` snapshots product names preferring Georgian (`product.name.ka || product.name.en`), so an English-browsing customer's order record shows Georgian names. `app/[locale]/layout.js` re-imports the message JSON itself instead of using `getMessages()`, duplicating `i18n/request.js`. And the return page `postMessage`s the order id to `window.parent` and `window.opener` with a `"*"` target origin.
