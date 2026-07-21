# Khinkalito — Project Overview

Khinkalito is a delivery website for a single Georgian khinkali restaurant. Customers browse the menu, build a cart, pay by card, and the kitchen gets a WhatsApp message. That's the whole loop. It's built on Next.js 15 with the App Router, Prisma against a Supabase Postgres, and it runs fully bilingual in English and Georgian.

The audience is straightforward: people in Tbilisi who want khinkali delivered, and one restaurant owner who needs to run the shop without touching code.

## What a customer does

Everything happens on one page. The menu grid pulls products from the database, and each khinkali comes in two weights — 0.5 kg and 0.8 kg — priced separately. Pick a size, add it to the cart, adjust quantities in the drawer, then scroll to checkout.

Checkout asks for a name and a Georgian mobile number, which gets reformatted as you type into `+995 5XX XX XX XX` and validated on both the client and the server. For the address you can type it out or drop a pin on a map. The map runs on pigeon-maps with plain OpenStreetMap tiles and Nominatim for geocoding, so no API keys and no billing. It works both directions: click the map and the address fills in, type an address and the map recenters. There's a "use my location" button that keeps refining until it's within 25 metres.

Then you're redirected to Bank of Georgia's iPay to pay by card. There's no cash option and no customer account — the server re-prices every line item from the database before it talks to the bank, so nothing the browser sends about money is trusted.

## What the owner does

The admin panel lives at `/[locale]/admin` behind a username and password, and it's deliberately unlinked from the site — you get there by typing the URL. Products are created and edited inline with separate English and Georgian names and descriptions, prices per size, and an image upload that stores the bytes in Postgres.

Orders move through pending, preparing, sent and completed. The Payments tab lists every transaction with its gateway details, can re-sync statuses against the bank, and handles full or partial card refunds — refunds require the admin to re-enter their password and are cut off after seven days.

A Settings tab is the site's CMS. Phone number, hours, hero image, the manager WhatsApp numbers, and most of the homepage copy are editable, with English and Georgian panels side by side.

## Bilingual

Routes are locale-prefixed (`/en/...`, `/ka/...`) via next-intl. UI strings live in parallel `messages/en.json` and `messages/ka.json` catalogues with real Georgian translations — the brand renders as ხინკალიტო. Product names and settings copy are stored as `{en, ka}` JSONB, so content added through the admin panel is bilingual too. One toggle button in the header swaps locales and keeps you on the same page.

## Screens

All captures come from the app running locally against a copy of the real database.
Customer names, phone numbers and addresses in the admin screenshots are placeholder
data — no real customer details appear anywhere in this folder.

### Storefront

| | |
|---|---|
| ![Home](images/01-home-hero.png) | ![Menu](images/02-menu-products.png) |
| Landing page | Menu with per-size pricing |
| ![Checkout](images/03-checkout-delivery-form.png) | ![Map](images/04-map-location-picker.png) |
| Checkout details | Address ↔ map, both directions |

The Georgian side of the site: [home](images/06-home-hero-georgian.png) and
[menu](images/07-menu-products-georgian.png). The whole landing page in one image is
[here](images/05-home-full-page.png), and the cart drawer is
[here](images/16-cart-drawer.png).

### Admin

| | |
|---|---|
| ![Orders](images/10-admin-orders.png) | ![Products](images/09-admin-products.png) |
| Orders, filtered to show everything | Product editing |
| ![Payments](images/11-admin-payments.png) | ![Settings](images/12-admin-settings.png) |
| Payments and refunds | Settings, which double as the site's CMS |

Login screen: [08-admin-login.png](images/08-admin-login.png).

### Mobile

| | | |
|---|---|---|
| ![Mobile home](images/13-mobile-home.png) | ![Mobile menu](images/14-mobile-menu.png) | ![Mobile map](images/15-mobile-checkout-map.png) |
| Home | Menu | Checkout and map |
