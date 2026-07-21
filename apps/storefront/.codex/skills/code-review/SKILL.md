---
name: code-review
description: Apply after every implementation or refactor in this storefront and before reporting completion. Requires a focused self-review of the diff for architecture, quality, types, performance, regressions, and maintainability.
user-invocable: false
metadata:
  source: addyosmani/agent-skills (code-review-and-quality)
  adapted_for: @petshop/storefront
---

# Storefront code review

This is a mandatory final phase for changes under `apps/storefront`. Review the actual diff and affected callers before reporting completion; do not rubber-stamp a change because a command passes.

## Review checklist

### Architecture

- Does the change fit the existing route, view, query-hook, service, and model boundaries?
- Does it preserve Next.js server/client boundaries, routing, rendering, caching, and established React Query patterns?
- Does it reuse canonical project patterns rather than introduce a parallel implementation?

### Code quality and TypeScript

- Is there duplicate code, unused code/imports/files, unclear naming, or avoidable complexity?
- Are responsibilities clear and composition appropriate?
- Are types safe, nullable values handled, and casts/suppressions absent or justified at a validated boundary?

### Performance and regression safety

- Does it add unnecessary rendering, effects, API calls, client-side code, waterfalls, or bundle cost?
- Could existing flows, loading/error/empty states, RTL, accessibility, mobile behavior, i18n, money units, or cache invalidation regress?
- Are relevant edge cases and error paths covered?

## Finish gate

1. Inspect `git diff` and affected callers; remove issues found within task scope.
2. Run the narrowest relevant validation (including TypeScript validation for `.ts`/`.tsx` changes), then `git diff --check`.
3. Report what was reviewed, commands run, and any checks that could not run. Do not claim tests, type checks, or manual verification that did not occur.

