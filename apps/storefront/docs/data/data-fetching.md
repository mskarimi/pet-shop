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
