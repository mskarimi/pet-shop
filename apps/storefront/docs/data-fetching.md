# Data fetching and React Query

`src/lib/react-query/query-client.ts` configures 60-second stale time, one retry, no window-focus refetch. A per-browser `QueryClient` is held by the root provider; server routes create separate clients for prefetch/dehydrate.

Query-key factories are centralized in `src/queries/keys.ts`. Keys use domain prefixes and stable parameter objects, for example `orders.list(params)`, `orders.detail(id)`, `carts.current`, and `wallet.topUp(id)`. Do not create ad-hoc equivalents in views. One legacy fulfillment removal key (`["fulfillment"]`) remains in `cart-cache.ts`; preserve it until migrated deliberately.

Options shared by server prefetch and client queries live in `*-options.ts`. Hook modules are Client Components and wrap `useQuery`/`useMutation`. Mutation success generally invalidates a domain prefix:

- cart/shipping/payment-collection mutations: `carts.all`;
- cancellation: all orders, specific order, customer, wallet/account/top-ups;
- wallet checkout: cart, customer, order, wallet/account;
- successful top-up result: wallet/account/top-ups.

After a completed online or wallet order, `clearActiveCart` removes the server cookie and revalidates cart/fulfillment/order tags; `clearActiveCartQueryState` cancels/removes cart and fulfillment queries, writes current cart `null`, and invalidates orders.

Server actions revalidate per-browser cache tags based on `_medusa_cache_id`. The code shown does not create that cookie; Needs verification: confirm where deployment establishes it before relying on tag isolation.
