# Data fetching and React Query

`src/lib/react-query/query-client.ts` configures a 60-second default `staleTime`, one retry, and no window-focus refetch. No default `gcTime`, suspense, or query error boundary is configured. The root provider creates one browser client and exposes devtools only in development; each server prefetch creates a fresh client.

All keys belong to factories in `src/queries/keys.ts`. Options reused by server and client belong in `*-options.ts`; hooks wrap `useQuery`/`useMutation` in domain files. A neutral shape is:

```ts
export const entityQueryKeys = {
  all: ["entities"] as const,
  list: (params?: EntityParams) => ["entities", "list", params] as const,
}

export const entityQueryOptions = (params?: EntityParams) =>
  queryOptions({
    queryKey: entityQueryKeys.list(params),
    queryFn: () => EntityService.list(params),
  })
```

Mutations must trace every affected domain and either set known response data or invalidate. Cart mutations invalidate `carts.all`; cancellation invalidates order/customer/wallet keys; wallet checkout invalidates cart/customer/order/wallet keys; top-up return processing invalidates wallet keys. Completion additionally calls `clearActiveCart` (cookie and server tags) and `clearActiveCartQueryState` (cancel/remove/set null/invalidate orders). Preserve online checkout, wallet checkout, and top-up completion as separate flows.

Enabled dependent queries guard required IDs. Order pagination uses `keepPreviousData`; category listing uses `infiniteQueryOptions`, offset-derived pages, `getNextPageParam`, and a 30-second override. Product option lookup retains previous data. No optimistic `onMutate`/rollback implementation exists; local optimistic quantity UI in an older product card is not a cache convention. Axios accepts `AbortSignal` options and cart line mutations expose it, but general query cancellation is not established.

Server prefetch/dehydrate is verified for product, category, and checkout customer data. Do not add hydration without prefetch merely by analogy. Components must not construct URLs, invent keys, or copy API data into state without an editable-draft reason. Avoid duplicate requests by sharing options/keys and hydrated cache. Payment/cart/order/wallet mutation changes require cache-impact tracing.

`Legacy`: `cart-cache.ts` removes `["fulfillment"]`, the only ad hoc key found. See the [Next.js cache audit](nextjs-session-cache.md) for server cache and Router Cache behavior.

## Session-dependent cache

Treat authenticated account data and the active cart as session-dependent. On successful sign-out, cancel their in-flight reads and remove the previous session's data. Invalidation alone can leave old values available while a refetch runs. The tasks below track the gap in the current implementation.

**Current behavior:** `useCustomerLogoutMutation` delegates to `executeCustomerLogout` and `clearSessionQueryCache` ([session cache](../../src/queries/session-cache.ts), [logout hook](../../src/queries/customers.ts)). `sessionQueryKeyGroups` in [query keys](../../src/queries/keys.ts) covers `customers`, `carts`, `orders`, `wallet` (including `topUps` and `topUp`), and `paymentResults`, while keeping region-scoped `paymentProviders` and public catalog/content queries intact. Session queries wrap `queryFn` in `runWithSessionEpoch`, polling hooks (`usePaymentResultQuery`, `useWalletTopUpStatusQuery`) gate `enabled` and `refetchInterval` on `useIsSessionActiveForId` and `isAuthenticatedCustomer(customer)` (paired with bounded same-origin session recovery in `usePaymentResultSessionRecovery`), and session mutations check `isCurrentSessionCacheEpoch` before writing cache state. On sign-out errors, `classifyCustomerBridgeAuthState` inspects `/api/app/customer/me`: `executeCustomerLogout` clears session caches and converges to guest (`already_signed_out`) only on a definitive `401` (`unauthenticated`), while preserving the active session cache and rethrowing for retry when auth remains `authenticated` (`200`) or `inconclusive` (`502`/`503`/`504`/network timeout). `useCustomerQuery` uses `fetchCustomerSessionWithEpoch` (`retry: false`) to map definitive `401` to `null` and propagate transient/inconclusive failures. When `already_signed_out` occurs after a failed `signout` Server Action, both logout callers ([header logout](../../src/modules/layout/components/header-account/user-account-popover.tsx), [account navigation](../../src/modules/account/components/account-nav/index.tsx)) use `window.location.replace("/account")` to bypass an un-invalidated Next.js Router Cache. `clearSessionQueryCache` resets `customers.me` and `carts.current` to `null` with `updatedAt: 0` and clears all SEP idempotency storage keys.

### Inventory

| Domain | Query keys and cached data |
| --- | --- |
| Customer | `customers.me` stores the current customer, profile and address data. Customer reads can include orders through `*orders`. |
| Cart and fulfillment | `carts.current` stores items, contextual totals, applied promotions, contact and address data, shipping selections, and checkout state when returned. `carts.shippingOptions(cartId)` depends on the active cart and its destination. This applies to guest carts too. |
| Orders | `orders.list(...)`, `orders.detail(id)`, and `orders.cancellationEligibility(id)` store purchase history, order details, and cancellation eligibility. |
| Wallet | `wallet.me`, `wallet.transactions(...)`, `wallet.topUps`, and `wallet.topUp(id)` store balances, transaction history, and top-up state. Top-up details poll while pending or processing. Include the whole `wallet` family. `wallet.storeCreditAccounts` appears in invalidation calls but has no separate query reader in the current storefront. |
| Payment result | `paymentResults.detail(resultId)` stores a customer-owned payment result and can poll while pending. Stop the old session's polling as part of cleanup. |

Sources: [query keys](../../src/queries/keys.ts), [customer](../../src/lib/data/customer.ts), [cart options](../../src/queries/cart-options.ts), [shipping queries](../../src/queries/cart.ts), [orders](../../src/queries/orders.ts), [wallet](../../src/queries/wallet.ts), [wallet options](../../src/queries/wallet-options.ts), and [payment result polling](../../src/views/payment-result/services/use-payment-result.ts).

Blog content, categories, regions, and geographic lookups are shared data. `paymentProviders.list(regionId)` sends no customer credentials and remains reusable across sessions. Public catalog SSR/data loaders ([homepage prefetch](../../src/views/home/index.tsx), [category prefetch](../../src/views/category/services/index.ts), [product reads](../../src/lib/data/products.ts), and [variant reads](../../src/lib/data/variants.ts)) omit customer auth headers so hydrated and client catalog entries stay consistently public and reusable across accounts.

The SEP top-up form stores an idempotency key and Rial amount in tab `sessionStorage` scoped by customer ID under `petshop:wallet-top-up:sep-key:<customerId>` ([SEP idempotency](../../src/views/wallet/utils/sep-idempotency.ts), [SEP top-up form](../../src/views/wallet/components/wallet-top-up-form.tsx)), and sign-out clears all scoped and legacy entries.

### Implementation tasks

- [x] **1. Define session query groups.** Added `customers.all`, `wallet.all`, `paymentResults.all`, and `sessionQueryKeyGroups` in [query keys](../../src/queries/keys.ts), keeping `paymentProviders` outside cleanup and keeping `clearActiveCartQueryState` separate from sign-out.
- [x] **2. Clear the previous session on sign-out.** Implemented `clearSessionQueryCache`, `executeCustomerLogout`, `runWithSessionEpoch`, `useIsSessionActiveForId`, and mutation epoch guards across [session cache](../../src/queries/session-cache.ts), [logout hook](../../src/queries/customers.ts), and session query/mutation hooks; verified via [session-cache tests](../../scripts/test-session-cache.mjs) and live browser logout.
- [x] **3. Verify server cache and session transitions.** Verified locally per [Next.js logout and verification tasks](nextjs-session-cache.md#logout-and-verification-tasks).
- [x] **4a. Verify contextual catalog pricing.** Removed customer header forwarding from public catalog loaders; verified with an isolated local customer-group `sale` price-list fixture (`100,000` IRR base vs `75,000` IRR Account A) that Medusa `/store/products` returns `100,000` IRR (Guest), `75,000` IRR (Account A), and `100,000` IRR (Account B), while storefront public catalog routes (`/`, `/categories/dog`, `/products/<handle>`) consistently serve public `100,000` IRR across Guest -> A -> Guest -> B (zero `75,000` IRR leakage in HTML, RSC, or React Query) and authoritative `/cart` pricing applies `75,000` IRR subtotal (`82,500` IRR total incl. 10% tax) for A after OTP login and `100,000` IRR subtotal (`110,000` IRR total) for Guest and B.
- [x] **4b. Isolate SEP retry state.** Scoped `sessionStorage` SEP idempotency keys by `customerId` + Rial amount and verified same-customer reuse vs cross-customer isolation in [session-cache tests](../../scripts/test-session-cache.mjs).
- [x] **5. Add regression coverage.** Verified Node/React Query tests ([session-cache tests](../../scripts/test-session-cache.mjs): bridge status mapping, logout error recovery across valid-auth/cleared-auth/5xx/timeout, epoch guards, SEP isolation, static contracts) and same-tab Playwright Chrome E2E scenarios against local backend/storefront: delayed Account A response across A -> logout -> B, payment-result (`ckad_*`) and wallet top-up (`wtu_*`) polling stop on logout, forced logout failures (valid auth `200`, bridge `504` with cookie present, and cleared-cookie `401` convergence), both logout entry points, Back/Forward, public cache reuse, and guest cart -> OTP login -> automatic `/cart` repricing and checkout enablement without manual reload.

## Repository references inspected

All files in `src/queries`, `src/lib/react-query`, representative route hydration, and commerce mutation callers.

## Category listing pagination tasks

Default to newest first when no sort is selected. Apply catalog filters and sort to the entire eligible result on the backend before selecting a page. For price sorting, use the lowest effective regional price among purchasable variants, consistent with the product card. Place products with no priced purchasable variant at the end in both price directions. With unchanged query inputs and catalog data, loading another page preserves the order and position of every product already displayed. Changing the category, filter, or sort starts a separate result at page one.

| Task | Status | Acceptance criteria |
| --- | --- | --- |
| CATEGORY-PAGE-01 | Closed | Apply category and other listing filters before pagination. Use newest first by default and support price low to high and high to low across the full filtered result. Rank by the lowest effective regional price of a purchasable variant. Place products with no priced purchasable variant last in both price directions. Break equal timestamps and equal prices by product ID. Preserve published-product and sales-channel constraints. Document and regenerate OpenAPI if the API contract changes. |
| CATEGORY-PAGE-02 | Closed | Render backend products in response order in all three modes. With fixed catalog data and unchanged query inputs, append later pages under the same query key without client-side filtering or sorting, moving existing cards, or producing duplicate cards across page boundaries. Use a separate query key for changed filter or sort inputs and prevent late pages from the previous query from entering the current list. Keep existing cards visible during loading and on next-page failure. Allow retry of the failed page. |
| CATEGORY-PAGE-03 | Closed | Verify backend ordering and filters across multiple pages, including equal keys, a cheaper unavailable variant, products without a priced purchasable variant at the end in both price directions, and a final partial page. In isolated Chrome, use a fixed dataset with at least two pages for each mode. Verify newest first with no sort parameter and test both explicit price directions. Assert that existing product IDs retain their positions and later pages append in global order. Verify that changing a category or sort resets pagination and that a next-page error and retry preserve the loaded cards. |

**Implementation and verification record:**
- Backend (`apps/backend`): Implemented pure ranking/ordering helpers in `src/api/store/products/listing-sort.ts` and custom `GET /store/products` in `src/api/store/products/route.ts`, documented the contract in `src/api/openapi.ts`, and regenerated `apps/storefront/openapidoc.json` from an isolated local backend against `sep_integration_local` + Redis DB 15 (`STOREFRONT_OPENAPI_URL=http://127.0.0.1:9199/api-docs pnpm --filter @petshop/storefront fetch-openapi`).
- Storefront (`apps/storefront`): Updated `src/queries/category-products.ts` (maps `created_at` -> `-created_at`, `price_asc`, `price_desc`, forwards `AbortSignal`, guards empty `nextPage`), `src/views/category/index.tsx` (normalizes `sortBy`), `src/lib/i18n/locales/fa/common.json` (`category.grid` strings), and `src/views/category/components/category-product-grid.tsx` (removed client sorting, deduplicates by `product.id` in backend response order, keeps loaded cards visible during next-page loading/error, and renders an inline RTL error alert with Retry).
- Checks run and passed after edits:
  - `pnpm --filter @petshop/backend test:unit -- src/api/store/products/__tests__/listing-sort.unit.spec.ts` -> 1 suite, 5 tests passed.
  - Final API run with isolated PostgreSQL and Redis: `pnpm --filter @petshop/backend test:integration:http -- integration-tests/http/store-products-pagination.spec.ts` passed 3/3 tests. Coverage includes filtering before pagination, deterministic ties, both regional price directions, unavailable variants, the final partial page, missing pricing context, and ascending and descending product IDs via `order=id` and `order=-id`. The suite also checked the served `/api-docs` operation.
  - The final OpenAPI `order` parameter is a string with default `-created_at`. It documents supported product fields, the `-` prefix for descending order, and both price modes. The snapshot was regenerated from the isolated backend after this update. Its diff is scoped to `GET /store/products`.
  - `pnpm --filter @petshop/backend build` -> backend and admin builds succeeded.
  - `pnpm --filter @petshop/storefront lint` -> passed with 0 lint errors.
  - `pnpm --filter @petshop/storefront exec tsc --noEmit` -> passed with 0 TypeScript errors.
  - Isolated Chrome (`PLAYWRIGHT_MODULE=... node scripts/test-home-category-browser.mjs`) -> 5/5 checks passed (preserving existing homepage & category sidebar/newest-append regression).
  - Isolated Chrome (`PLAYWRIGHT_MODULE=... node scripts/test-category-pagination-browser.mjs`) passed 6/6 scenarios in the final rerun. In all three modes, page two appended in the expected order and the original cards kept their positions. The suite also verified category and sort resets, late-response isolation, and next-page error and retry.
  - `git diff --check` -> clean (0 whitespace/conflict issues).
- Unverified criteria: None.

### Production acceptance

- **Release.** Backend and Storefront run `ed1d2bc`. The Backend schema and script migrations each exited with code 0. The Backend container became healthy and `/health` returned HTTP 200 before the separate Storefront deployment started. The Storefront container became healthy and `/categories` returned HTTP 200. CMS retained its prior release.
- **Resources.** RAM and free swap checks passed before each build. The temporary 1 GiB swap file was removed after both containers were confirmed healthy.
- **CATEGORY-PAGE-01.** Production Chrome verified newest first as the default and both price directions. Unavailable products followed priced, purchasable products in both price modes.
- **CATEGORY-PAGE-02 and CATEGORY-PAGE-03.** In all three modes, page-two products appeared below the first page. After scrolling down and back, the product IDs, row assignments, and grid-relative positions of the first two rows matched the original observations. This read-only production check complements the isolated API and Chrome runs above.
