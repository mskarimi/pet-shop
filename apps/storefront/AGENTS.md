# Storefront agent guide

Read the root [agent guide](../../AGENTS.md) first.

- Keep App Router `page.tsx` files thin; put feature composition in `src/views/<feature>` and reusable primitives in `src/components/ui`.
- Server Components are the default. Add `"use client"` only for hooks, state, effects, browser APIs, or event handlers. Keep cookie/JWT access in `src/lib/data/*` server actions.
- Use `src/lib/api/services/*` for HTTP shapes, `src/lib/data/*` for authenticated server orchestration/cache tags, and `src/queries/*` for client React Query behavior.
- Add query keys only in `src/queries/keys.ts`; invalidate the domain prefix after mutations. Preserve cart cleanup in `cart-cache.ts` after completion.
- Use `convertToLocale` for backend Rial display and explicitly convert Toman input to Rial only at input boundaries.
- Put visible Persian text in `src/lib/i18n/locales/fa/common.json`. Preserve `<html lang="fa" dir="rtl">`, logical layout, and mobile states.
- Check `openapidoc.json` and backend implementation before changing an API assumption.

Commands: `pnpm --filter @petshop/storefront dev`, `lint`, `build`, and `fetch-openapi`. There is no test or typecheck script; build ignores TypeScript errors.

[Architecture](docs/architecture.md) · [data fetching](docs/data-fetching.md) · [UI](docs/ui-conventions.md) · [routing](docs/routing.md) · [i18n](docs/i18n.md)
