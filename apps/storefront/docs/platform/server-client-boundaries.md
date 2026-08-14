# Server/client boundaries

App Router files are Server Components unless marked `"use client"`. Keep routes server-first for metadata, parameters, `headers()`, cookie-backed data, redirects/not-found, and prefetch/dehydrate. Add a client boundary at the lowest coherent subtree needing React state/effects, event handlers, browser APIs, `useSearchParams`, i18next client hooks, or React Query hooks.

A route that reads request headers or cookies is request-rendered; do not combine that dependency with static/ISR output. Use explicit dynamic rendering when the per-request value affects server HTML (for example, crawler-specific output).

`src/lib/data/*` and feature services marked `"use server"` may import `src/lib/data/cookies.ts` (`server-only`). Never import those cookie helpers into client code. Values passed through a Server-to-Client boundary must be serializable; QueryClient itself is dehydrated, never passed.

| Requirement | Server | Client |
| --- | ---: | ---: |
| Static/dynamic metadata | Yes | No |
| Cookie/JWT header access | Yes | No |
| Redirect/not-found before render | Yes | No |
| Initial SEO/product/category data | Common | Hydrated consumer |
| Interactive form/dialog | No | Yes |
| React Query mutation/refetch | No | Yes |
| Browser history/location/storage | No | Yes |
| User-triggered refresh | No | Yes |

The root providers are necessarily client boundaries nested inside a server layout. Server prefetch uses `createQueryClient`, query options where available, and `dehydrate`/`HydrationBoundary`. `Legacy/Common inconsistency`: the orders page renders an empty hydration boundary; do not copy that as proof prefetch happened. Loading and not-found files exist, but no `error.tsx` was found. `Needs verification`: a project policy for adding route error boundaries.

`Canonical`: the shared Header category tree is public server data cached with Next `unstable_cache` under `navbar-categories-v1` for 3600 seconds. Its callback must remain request-independent and use the server Axios origin (`MEDUSA_INTERNAL_URL`); `CategoryNavigation` receives the tree as props and never refetches it. Successful empty data is valid; an upstream failure is caught only at the Navbar availability boundary, where the existing Categories link is rendered. Admin category changes can take about one hour to appear unless a deliberately scoped invalidation is introduced.

Use `redirect`/`notFound` on the server when the decision is known there. Sanitize client callback URLs before `router.replace`; the OTP form accepts only a single-slash relative path.
