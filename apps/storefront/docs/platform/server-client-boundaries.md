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

`Canonical`: the shared Header category tree is public server data cached with Next `unstable_cache` under `navbar-categories-v1` (key and tag) for 3600 seconds via paginated `GET /store/product-categories` (`offset`/`limit`) and non-orphan root building (`getNavbarCategoryTree`). Its server callback remains request-independent and uses `MEDUSA_INTERNAL_URL`. `Nav` passes a serializable `NavbarCategorySnapshot` (tree + validation/expiry timestamps) to `CategoryNavigation`, which preserves older validated snapshots over stale prerenders during SPA navigation and performs a single-flight same-origin refresh via `GET /api/app/navigation/categories` (`useNavbarCategoryRefresh`) only on `hidden -> visible` tab return past expiry (with bounded failure retry cooldown). Confirmed refreshes are committed to `.next/cache/fetch-cache/navbar-categories-v1.snapshot.json` before `recentConfirmed` or `200 fresh` is returned, so failed durable writes emit `navbar_categories_snapshot_persist_failed`, return HTTP `503` `persistence_failure`, preserve the prior durable snapshot and freshness deadline without promoting memory-only results, and remain retryable. Independent writers sharing the same snapshot file serialize compare-and-publish through an atomic sibling directory-token lock (`navbar-categories-v1.snapshot.json.lock/` containing `<token>.lock`) acquired via temp-dir `rename(2)` (`2s` bounded lock timeout) and released via token-scoped `unlink(2)` plus empty-only `rmdir(2)`, never preempting a live local owner process by age (`staleLockMs`) and reclaiming dead local PIDs, recycled self-PIDs (`instanceId`), expired foreign-host locks, or long-corrupt entries by unlinking only the observed stale filename and calling empty-only `rmdir(2)` (no `.reclaim` coordinator, eliminating stale-remover races against replacement live locks) before same-directory atomic temp-file `rename(2)` so older validations cannot replace newer ones and readers never observe partial JSON (scoped to single-host POSIX local filesystems supporting atomic directory `rename(2)`, empty-only `rmdir(2)`, and same-directory file `rename(2)` within a shared PID namespace; multi-host/NFS shared storage requires an external lock/store). Because Medusa `GET /store/product-categories` provides no signal distinguishing intentional emptiness from transient `200 []`, empty upstream responses are classified `unclassified_empty`, never cached as authoritative, and preserve warm usable roots; cold failures and unclassified empty responses render the fallback `/categories` link without failing `(main)`.

Use `redirect`/`notFound` on the server when the decision is known there. Sanitize client callback URLs before `router.replace`; the OTP form accepts only a single-slash relative path.
