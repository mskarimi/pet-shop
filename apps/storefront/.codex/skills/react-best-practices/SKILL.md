---
name: react-best-practices
description: Apply when writing, refactoring, or reviewing React 19 components, hooks, client data flows, or rendering performance in this storefront. Promotes reusable composition, clear state ownership, hook correctness, and measured performance.
user-invocable: false
metadata:
  source: vercel-labs/agent-skills (react-best-practices)
  adapted_for: @petshop/storefront
---

# React 19 best practices

Apply to `apps/storefront` only. Inspect the route/view, existing components, hooks, query keys, service layer, translations, and callers before changing behavior.

## Design and reuse

- Search existing components, hooks, and utilities before creating one. Reuse the canonical pattern; do not create near-duplicate components with overlapping responsibilities.
- Prefer composition and explicit APIs over boolean-prop growth or copied markup. Keep presentation separate from business/data orchestration.
- Keep a component focused on one coherent responsibility. Extract a reusable hook only when it owns repeated behavior or state transitions, not merely to move lines elsewhere.

## State and hooks

- Use the Rules of Hooks. Keep state minimal and local to the lowest owner; derive values during render when possible.
- Do not mirror props, server data, or computed values in state without a real synchronization requirement.
- Avoid `useEffect` for derived state, event-driven work, or data that can be rendered/fetched through the established server or React Query pattern. Every effect needs a clear external synchronization purpose and complete dependencies.
- Preserve React Query ownership: service wrappers do not own UI state; query hooks own keys, caching, retries, and invalidation.

## Rendering and performance

- Fix data waterfalls and unnecessary client work before adding memoization. Parallelize independent work and minimize data serialized to client components.
- Avoid avoidable re-renders through stable ownership, focused component boundaries, and targeted state. Use `memo`, `useMemo`, or `useCallback` only with a measured or evident benefit and correct dependencies.
- Load heavy or optional client code only when needed. Do not add a dependency or abstraction without checking existing capabilities.

## Storefront constraints

- Keep Persian text in i18next resources, preserve RTL/logical styling, accessibility, and responsive behavior.
- Validate relevant loading, empty, error, and interactive states, then run the applicable lint/type checks and `git diff --check`.

