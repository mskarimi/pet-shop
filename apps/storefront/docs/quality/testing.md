# Testing and validation

Storefront checks use Node's built-in `node:test` runner (`scripts/*.mjs` with `jiti`, or `--experimental-strip-types` for `.ts`) and standalone Playwright scripts against local loopback fixtures. No test runner (Jest/Vitest) or Playwright package is declared in [package.json](../../package.json).

## Core validation commands

```sh
pnpm --filter @petshop/storefront lint
pnpm --filter @petshop/storefront exec tsc --noEmit
pnpm --filter @petshop/storefront build
pnpm --filter @petshop/storefront analyze
git diff --check
```

- **TypeScript limitation:** there is no `typecheck` script in `package.json`. [next.config.js](../../next.config.js) sets `typescript.ignoreBuildErrors: true`, so `build` (and `analyze`, a non-routine bundle check) does not prove type safety. Always run `pnpm --filter @petshop/storefront exec tsc --noEmit` alongside `lint`.
- **Root scripts:** `pnpm lint` and `pnpm test` orchestrate Turbo tasks and can fail where other workspaces lack matching scripts; prefer workspace-filtered commands above.
- **Non-test utility:** `pnpm --filter @petshop/storefront fetch-openapi` (`scripts/fetch-openapi.js`) regenerates `openapidoc.json` from a running backend at `http://localhost:9000/api-docs`.

## Package test scripts (`apps/storefront`)

| Command | Script | Coverage |
| --- | --- | --- |
| `pnpm --filter @petshop/storefront test:cart-image` | `scripts/test-cart-line-item-image.mjs` | Line-item image fallback, `*items.product.images` projection across `DEFAULT_CART_FIELDS` and `CHECKOUT_CART_FIELDS` |
| `pnpm --filter @petshop/storefront test:cart-options` | `scripts/test-cart-line-item-options.mjs` | Line-item option resolution, `*items.variant.options` projections, shared option component usage |
| `pnpm --filter @petshop/storefront test:otp-signin` | `scripts/test-otp-signin.mjs` | OTP verify handler, session cookie/cart-transfer resilience, callback URL sanitization, dynamic route contract |
| `pnpm --filter @petshop/storefront test:sep-limits` | `scripts/test-sep-amount-limits.mjs` | Checkout SEP bounds & fallback selection, Toman-to-Rial top-up boundary parsing |
| `pnpm --filter @petshop/storefront test:session-cache` | `scripts/test-session-cache.mjs` | Session query key isolation, logout cache/epoch clearing, `/api/app/customer/me` bridge, SEP key scoping, regular vs checkout cache invalidation |

## Direct Node harnesses (`apps/storefront/scripts/`)

| Command (run from `apps/storefront`) | Coverage |
| --- | --- |
| `node scripts/test-checkout-line-item-pricing.mjs` | Pre-tax checkout line pricing (tax-inclusive/exclusive, qty > 1, discounts), `CHECKOUT_CART_FIELDS` scope, `validateCheckoutQuote`, `409` recovery & `cleared: true` cache clearing, session-epoch guards, quantity-edit retry, removed-line quote guards |
| `node scripts/test-same-origin-routing.mjs` | Browser `/api/commerce` and `/api/content` bases, server origin normalization, `createDevelopmentRewrites`, media URL normalization |
| `node scripts/test-navbar-category-cache.mjs` | Navbar category tree pagination (>100 records), SWR coalescing, durable snapshot file locking & fallback |
| `node --experimental-strip-types scripts/test-homepage-articles.ts` | Homepage blog merge (overlap, order, backfill, limit, title collisions, empty sources, immutability) |

## Real-browser Playwright scripts

Storefront-local browser scripts spawn a loopback `127.0.0.1` HTTP fixture server and run `next dev` from a temporary copy with its own `.next` directory. The fixture's Next.js data cache and navbar snapshot stay separate from the local storefront. The scripts abort non-local requests and require:
- Local Google Chrome binary (`channel: "chrome"`).
- `PLAYWRIGHT_MODULE` set to the absolute path of an installed `playwright` package (unless already resolvable by Node).

| Command (run from `apps/storefront`) | Coverage |
| --- | --- |
| `PLAYWRIGHT_MODULE=<abs-path> node scripts/test-account-checkout-browser.mjs [focus]` | Profile & address hydration/navigation (`profile`, `addresses`, `addresses-cold-navigation`) and checkout delayed removal, quantity races, `CHECKOUT-QUOTE-08` late-quote/payment guards, and removed-line quote/`409` recovery (`checkout`, `checkout-quote-08`; omit focus to run all) |
| `PLAYWRIGHT_MODULE=<abs-path> node scripts/test-home-category-browser.mjs` | RTL `1280×900` & `390×844` homepage FAQ icon swap (`Plus`/`XMark`) + keyboard operability, absence of `"خریدتان را ادامه دهید"`, and category sidebar without counts (nested links, RTL indentation, active/ancestor states) in desktop `<aside>` and mobile `BottomSheet` |

Backend-driven Storefront browser suites (`cart-repricing-browser.spec.ts`, `cart-repricing-jibimo.spec.ts`, `sep-amount-limits-browser.spec.ts`) boot Medusa + `next dev` together using `SEP_STOREFRONT_PLAYWRIGHT_MODULE` and isolated `sep_integration_local` Postgres + Redis DB 15; see [checkout](../../../../docs/flows/checkout.md) and [online payment](../../../../docs/flows/online-payment.md).

## Current coverage vs. pending checks

- **Current verified coverage:**
  - `STOREFRONT-BROWSER-01` verified via `scripts/test-home-category-browser.mjs` at `1280×900` (desktop) and `390×844` (mobile) Persian RTL.
  - Cart field contracts, session/logout cache isolation, checkout pre-tax pricing, `409` conflict/cache-clearing (`CHECKOUT-QUOTE-07`), late quantity-quote & payment guards (`CHECKOUT-QUOTE-08`), guest `/cart` repricing (`CHECKOUT-BROWSER-01`), legacy mock Jibimo `409` recovery (`CHECKOUT-BROWSER-02`), SEP amount limits, OTP verify bridge, navbar category cache, same-origin routing, and homepage blog merge.
- **Pending / missing automated checks:**
  - Homepage blog: mapped identifier fallback, detail-session tracking, no listing view increments, CMS draft rejection, `/blog` vs `/blogger` activation.
  - Storefront UI unit/component coverage for payment-result polling, wallet top-up form states, and order cancellation UI.
  - Live SEP gateway (`SEP-01` in [online payment](../../../../docs/flows/online-payment.md), pending explicit merchant approval).
