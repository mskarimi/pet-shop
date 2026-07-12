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

`Legacy`: `cart-cache.ts` removes `["fulfillment"]`, the only ad hoc key found. `Needs verification`: the code consumes `_medusa_cache_id` for per-browser Next cache tags but no creator was found; confirm deployment ownership before relying on isolation.

## Repository references inspected

All files in `src/queries`, `src/lib/react-query`, representative route hydration, and commerce mutation callers.
