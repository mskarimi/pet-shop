# Storefront architecture

Next 15 App Router route groups live under `src/app`. Root layout initializes Persian translations and wraps the tree in `ReactQueryProvider`; `(main)/layout.tsx` adds navigation, footer, and mobile bottom navigation.

Layers:

- `src/app`: route, metadata, redirect, server prefetch, and hydration boundaries.
- `src/views`: feature pages organized into components/sections/hooks/services/types/utils.
- `src/components/ui`: current reusable primitives. `src/modules` contains shared/legacy Medusa-derived layout, order, common, shipping, and skeleton pieces.
- `src/lib/api`: Axios configuration and typed endpoint services.
- `src/lib/data`: `"use server"` operations, Medusa SDK use, auth headers, cookies, and Next cache-tag revalidation.
- `src/queries`: React Query options, hooks, keys, invalidation, and cache cleanup.
- `src/lib/i18n`, `src/lib/util`: translations and domain-neutral utilities.

Server Components prefetch authenticated queries where useful (checkout customer, account routes), dehydrate them, and redirect before rendering. Client view roots then use hooks for interactive/loading/refetch state. Never import `server-only` cookie helpers into a Client Component; call a server action or an HTTP service appropriate to the boundary.

The storefront has both Axios and Medusa SDK paths. Follow the neighboring feature rather than introducing a third client. Axios automatically sends credentials, locale, and publishable key; server calls add authorization from the HTTP-only JWT cookie.
