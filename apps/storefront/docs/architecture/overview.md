# Storefront architecture

The Next.js 15 App Router storefront renders a Persian/RTL Medusa shop. Root `src/app/layout.tsx` loads translations, `ReactQueryProvider`, and the toaster; `(main)/layout.tsx` adds navigation, footer, mobile navigation, and `pb-24 md:pb-0` content clearance.

```txt
Route/Page (server by default)
  -> View and feature components
    -> React Query hooks/options or server orchestration
      -> typed API service / Medusa SDK
        -> Medusa backend
```

This is the dominant dependency direction, but some server routes call `src/lib/data` directly before rendering. `src/app` owns URL interpretation, metadata, redirects/not-found, prefetch, and hydration. `src/views` owns feature composition and interaction. `src/components/ui` owns current cross-domain UI; active older shared code remains in `src/modules`. `src/queries` owns client server-state behavior. `src/lib/api/services` owns HTTP paths and shapes. `src/lib/data` owns server-only cookie/auth headers, SDK/API orchestration, and Next cache tags.

`Canonical`: backend entities remain the source of truth; React Query caches their client representation, and server cookies associate the authenticated customer and active cart. Business sequencing that spans API calls belongs in a server action/data wrapper or focused feature service, not in a primitive, route metadata function, or formatting utility. Views may coordinate UI steps but must not infer payment/order completion.

The project deliberately has two backend clients. Axios (`src/lib/api/client.ts`) supplies base URL, 10-second timeout, credentials, locale, publishable key, parameter serialization, and normalized errors. `src/lib/config.ts` configures the Medusa SDK and locale. `Common`: server actions add the HTTP-only JWT header and revalidate tags. `Should not be copied`: a third HTTP client or browser access to cookie helpers.

Strapi blog delivery is the deliberate exception: `src/lib/strapi` is server-only `fetch`, not a Medusa client and not a browser API client. Its typed mapper, published-only query, explicit population, ISR tags, media normalization, and webhook contract are canonical in [blog system](blog-system.md).

Server prefetch plus `HydrationBoundary` exists for product/category/checkout flows. Some boundaries are present without prefetch (orders), so hydration is not automatically evidence of SSR data ownership. See [server/client boundaries](../platform/server-client-boundaries.md) and [data fetching](../data/data-fetching.md).

## Source-of-truth rules

- Medusa/backend owns cart, order, payment, fulfillment, customer, and wallet state.
- `_medusa_jwt` and `_medusa_cart_id` are HTTP-only server cookies managed by `src/lib/data/cookies.ts`.
- `openapidoc.json` is the checked-in API contract; backend code resolves unclear behavior.
- `common.json` owns new static UI text; raw backend content may remain backend-supplied.
- Raw money remains Rial until the display/input boundary.

## Repository references inspected

`src/app/layout.tsx`, `src/app/(main)/layout.tsx`, representative route entries, `src/lib/api/client.ts`, `src/lib/config.ts`, `src/lib/data/cookies.ts`, and `src/queries/*`.
