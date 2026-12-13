# Next.js cache at session boundaries

Keep customer-specific commerce data request-scoped. On sign-out, the Next.js boundary is responsible for cookie changes and route rendering. See the [React Query inventory](data-fetching.md#session-dependent-cache) for browser query state.

## Cache inventory

| Layer | Verified in the storefront |
| --- | --- |
| Data Cache | No persistent Next.js cache consumer exists for customer, cart, shipping, orders, wallet, or payment-result reads. These paths read session cookies and use the shared Axios client. Legacy `_medusa_cache_id` and `CACHE_TAGS` plumbing had zero consumers and was removed. |
| Full Route Cache | The account layout reads the customer on the server and selects the dashboard or login slot. Profile, addresses, checkout and wallet can serialize private data in a per-request hydration payload. Home, category and product pages are explicitly dynamic. The payment-result route uses request parameters and checks auth for cart checkout results. |
| Router Cache | Next.js 15 invalidates it when the `signout` Server Action deletes cookies. Both logout handlers perform a single `router.replace("/account")` transition without concurrent `router.refresh()` on normal sign-out, use `window.location.replace("/account")` on `already_signed_out` fallback (when `signout` failed so Router Cache was not invalidated), and `@login/default.tsx` skips `?callbackUrl=` during intentional logout. |
| Shared server cache | Navigation categories use `unstable_cache` for one hour. Public regions use `fetch(..., { cache: "force-cache" })` and an in-process region value. Published Strapi content uses tagged fetch revalidation and request-level React memoization. These inputs are independent of the customer session. |

Next.js distinguishes route rendering from persistent data caching. `router.refresh()` refreshes the current route through the Router Cache. Data Cache entries have their own revalidation policy. [Next.js 15 caching guide](https://nextjs.org/docs/15/app/guides/caching).

[Server account layout](../../src/app/%28main%29/account/layout.tsx) · [Checkout payload](../../src/app/%28main%29/account/@dashboard/checkout/page.tsx) · [Payment result route](../../src/app/%28main%29/payment-result/page.tsx) · [Shared Axios transport](../../src/lib/api/client.ts) · [Navigation cache](../../src/lib/data/navbar-categories.ts) · [Regions](../../src/lib/data/regions.ts) · [Strapi transport](../../src/lib/strapi/client.ts)

## Session-dependent surfaces

| Surface | Audit point |
| --- | --- |
| Customer, profile, addresses | `/account` reads session cookies via the server customer loader. Profile and addresses prefetch customer data. `/api/app/customer/me` sets `force-dynamic` and `Cache-Control: private, no-store` on all responses (`200` authenticated, `401` `unauthenticated` for missing cookie or upstream `401`, `504` `upstream_timeout` for timeout/`408`/`504`, `502`/`503` `upstream_unavailable` for upstream 5xx/network failure). |
| Cart and shipping | `/cart` renders the client cart view. Server Actions resolve the active cart cookie and auth headers for cart and shipping requests. Checkout also includes authenticated customer data in RSC hydration. |
| Orders and wallet | Order pages read through client queries backed by server actions. The wallet page serializes a per-request balance query. Order details, cancellation eligibility, wallet transactions and top-up details all depend on the session. |
| Payment result | The route includes result identifiers in its request-driven render. The owned result and top-up queries fetch through server actions. |
| Contextual catalog | Home, category and product server reads omit customer auth headers so SSR hydration and browser queries share consistent public region pricing. |

[Customer bridge](../../src/app/api/app/customer/me/route.ts) · [Cart route](../../src/app/%28main%29/cart/page.tsx) · [Cart actions](../../src/lib/data/cart.ts) · [Fulfillment reads](../../src/lib/data/fulfillment.ts) · [Order reads](../../src/lib/data/orders.ts) · [Wallet reads](../../src/lib/data/wallet.ts) · [Payment reads](../../src/lib/data/payment.ts) · [Homepage prefetch](../../src/views/home/index.tsx) · [Category prefetch](../../src/views/category/services/index.ts) · [Product reads](../../src/lib/data/products.ts)

## Logout and verification tasks

The `signout` Server Action deletes `_medusa_jwt` and `_medusa_cart_id` ([logout action](../../src/lib/data/customer.ts), [cookie helpers](../../src/lib/data/cookies.ts)).

Local verification against `http://localhost:8000` confirmed `Cache-Control: private, no-store` on `/api/app/customer/me` (guest `401` and authenticated `200`, plus `502`/`503`/`504` failure mapping in unit tests) and `Cache-Control: no-store, must-revalidate` on both HTML and `RSC: 1` responses for `/account`, `/account/profile`, `/account/addresses`, `/account/orders`, `/account/wallet`, `/account/checkout`, `/cart`, and `/payment-result`, plus fixture-backed customer-group price-list catalog/cart verification (`100,000` IRR public catalog across Guest/A/B; `75,000` IRR subtotal / `82,500` IRR total for A vs `100,000` IRR subtotal / `110,000` IRR total for Guest/B in `/cart`). The storefront manages HTTP cache headers and server-side cache policy in Next.js.

- [x] **1. Make the private HTTP response policy explicit.** Added `force-dynamic` and `Cache-Control: private, no-store` across all [customer bridge](../../src/app/api/app/customer/me/route.ts) statuses (`200`, `401`, `502`, `503`, `504` via [bridge resolver](../../src/app/api/app/customer/me/bridge.ts)); verified through `http://localhost:8000` alongside HTML/RSC response headers on private routes and unit tests.
- [x] **2. Resolve legacy commerce cache tags.** Verified zero writers of `_medusa_cache_id` and zero callers of `getCacheTag`/`getCacheOptions` across the repository; removed unused tag plumbing from [cookie helpers](../../src/lib/data/cookies.ts) and callers while preserving Strapi tag/path revalidation and public navbar/region caches.
- [x] **3. Verify and stabilize logout navigation.** Captured baseline concurrent `router.refresh()` + `router.replace("/account")` aborts and Back/Forward stale header/title UI, removed `router.refresh()` in [header logout](../../src/modules/layout/components/header-account/user-account-popover.tsx) and [account navigation](../../src/modules/account/components/account-nav/index.tsx), guarded [login fallback](../../src/app/(main)/account/@login/default.tsx) during intentional logout, and verified both logout paths, Back/Forward, and OTP login + guest cart transfer in-browser.
- [x] **4. Add account-switch coverage for Next.js output.** Verified fresh HTML, `RSC: 1`, and serialized hydration payloads via `http://localhost:8000` across Guest, A, and B, plus live same-tab A->B switch, Back/Forward, and public SSR catalog reuse (`/` and `/categories`).
