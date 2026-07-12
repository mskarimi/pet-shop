# Routing

The storefront uses only `src/app`. `(main)` is a URL-transparent route group with shared chrome. Account uses parallel `@login` and `@dashboard` slots; `(settings)` is another URL-transparent group. Dynamic segments exist for category handles, product handles, and order IDs.

`Canonical`: a route reads promised Next.js 15 `params`/`searchParams`, owns metadata/static params/redirect/not-found/prefetch, then delegates UI to `src/views`. Category and product routes generate dynamic metadata and static params; static metadata uses server `t`. Search parameters own category sort/filter and authentication callback state. Preserve unrelated query parameters using `URLSearchParams` when updating URL state.

Protected account ownership is server-side: `account/layout.tsx` retrieves the customer and selects the dashboard/login slot; checkout additionally prefetches customer and redirects to a sanitized fixed callback. The index redirects to `/account/profile` after verifying the customer.

Loading files exist for account dashboard/account/cart. Local not-found files exist for cart and `(main)`, plus root not-found. No route `error.tsx` or route handler exists. Middleware currently performs no auth or locale redirect; it only applies an exclusion matcher. There is no locale URL segment.

`Should not be copied`: large interactive route files, client redirects when the server already owns the decision, guessed locale prefixes, treating query parameters as payment proof, or adding a route without checking its layout/parallel-slot behavior.

## Repository references inspected

All files under `src/app`, `src/middleware.ts`, category sidebar URL state, OTP callback sanitization, and payment-result parameter parsing.
