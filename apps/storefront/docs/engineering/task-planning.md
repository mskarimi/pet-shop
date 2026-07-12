# Task planning

Investigate before coding. Trace the route entry, view, related components, query hooks/options, service/data wrapper, query keys, translations, base UI, `openapidoc.json`, responsive behavior, nearest similar implementation, and tests. If API behavior remains unclear, inspect the backend route/schema/workflow/caller.

Before implementation, record files to edit and intentionally not edit, plus API, server/client boundary, cache invalidation, translation, responsive, RTL, money, authentication, payment/order/cart, and test impacts.

```md
## Root cause or current limitation

## Existing pattern to reuse

## Files to change

## Implementation steps

## Query/cache changes

## UI/RTL/responsive considerations

## Validation plan

## Risks and assumptions
```

Prefer the smallest complete change that fixes the root cause. Do not refactor adjacent legacy code unless the task requires it.

Stop and report rather than guess when the API shape conflicts with `openapidoc.json`, two plausible sources of truth cannot be reconciled, the money unit is unclear, server/client or authentication ownership cannot be verified, or payment/order state would require unsupported assumptions. Online payment, wallet checkout, and wallet top-up have independent completion/result paths and must remain separate.
