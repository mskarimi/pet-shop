---
name: next-best-practices
description: Apply when creating, changing, or reviewing Next.js 15 App Router code in this storefront. Enforces server-first rendering, correct client boundaries, caching, metadata, routing, and hydration-safe production patterns.
user-invocable: false
metadata:
  source: vercel/next.js (official Next.js guidance)
  adapted_for: @petshop/storefront
---

# Next.js 15 best practices

Apply to `apps/storefront` only. Read the nearest `AGENTS.md` and relevant `docs/platform/` guidance before changing a route, layout, loading/error boundary, server action, or rendering strategy.

## Server/client boundary

- Use Server Components by default. Keep pages and layouts server-first and thin.
- Add `"use client"` only to the smallest subtree that needs event handlers, client hooks, browser APIs, or local interactive state. Do not turn a page or layout client-side for one control.
- Before adding client state, a browser API, or `useEffect`, determine whether server rendering, a URL parameter, a form/server action, or an existing React Query hook already solves it.
- Keep cookies, JWT/auth headers, redirects, metadata, and authenticated orchestration server-only. Pass only serializable, minimal props across an RSC boundary.

## App Router and rendering

- Preserve the existing route structure and use App Router conventions (`page`, `layout`, `loading`, `error`, `not-found`, `route`) only for their intended scope.
- Select static, dynamic, or streaming rendering from data freshness and personalization requirements; document a non-obvious choice in the relevant canonical guide.
- Treat Next.js 15 `fetch` caching as explicit: choose `cache`, `next.revalidate`, tags, or dynamic rendering deliberately. Preserve the repository's React Query keys, invalidation, and server-cache behavior.
- Start independent server work in parallel and use meaningful Suspense/loading boundaries when streaming improves the user-visible path. Do not create request waterfalls.

## Production quality

- Provide route-appropriate metadata; preserve canonical, locale, and SEO behavior. Use `generateMetadata` only when metadata depends on verified dynamic data.
- Use `next/image`, `next/font`, and `next/script` according to the current project configuration; do not silently change image optimization settings.
- Prevent hydration mismatches: do not render browser-only values, time/random values, locale-variant output, or invalid HTML differently on server and client. Fix the cause rather than suppressing warnings.
- Respect Next.js 15 async request APIs (`params`, `searchParams`, `cookies`, `headers`) and await them where required.

## Validate

Review server/client boundaries, rendering/caching behavior, SEO metadata, error/loading states, and hydration risk. Run the narrowest applicable checks plus `pnpm --filter @petshop/storefront lint` for code changes and `git diff --check`.

