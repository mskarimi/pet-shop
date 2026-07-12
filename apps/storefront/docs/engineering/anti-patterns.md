# Anti-patterns

| Anti-pattern | Risk | Preferred alternative | Classification |
| --- | --- | --- | --- |
| New code in `src/modules` by default | Extends two architectures | Use `src/views` or `src/components/ui`; extend an existing module only when it owns behavior | Legacy pattern |
| URL/API call in a component | Duplicates contract/auth/errors | Typed `src/lib/api/services` plus query/data wrapper | General recommendation |
| Ad hoc query key | Splits cache | Add/reuse `src/queries/keys.ts` factory | General recommendation |
| Copying query data to local state | Stale duplicate truth | Read cache; localize only an explicit draft | General recommendation |
| Unnecessary `"use client"` | Larger client graph | Lowest interactive boundary | General recommendation |
| Hardcoded visible copy | Bypasses i18n | `common.json` and server/client translation helper | Repository issue |
| Scattered `/10` or `*10` | Financial unit bugs | `convertToLocale` and explicit top-up input boundary | General recommendation |
| Shared primitive owns page logic | Coupling | Feature service/hook/component composition | General recommendation |
| Large route file | Mixes routing and interaction | Thin route -> view | General recommendation |
| Duplicate base component | Divergent behavior/accessibility | Extend/compose existing UI | Repository issue |
| Guessed response fields/`any` | Hides contract break | OpenAPI/backend verification and precise types | General recommendation |
| Partial invalidation | Stale commerce UI | Trace all entity/list/account/cart keys and server tags | Repository issue |
| Query param proves payment | Security/state error | Backend result/order/top-up lookup | General recommendation |
| Desktop-only or physical-direction layout | Breaks phone/RTL | Mobile-first and RTL review | Repository issue |
| Empty hydration boundary | Complexity without SSR data | Prefetch matching options or omit boundary | Repository issue |
| Raw `toDateString()` | Non-Persian inconsistent output | Validated `Intl.DateTimeFormat("fa-IR")` utility | Legacy pattern |
| Third HTTP/global state/form library | Fragmentation | Existing Axios/SDK, React Query/local state, RHF/Zod | General recommendation |
| Unrelated cleanup | Review/regression risk | Smallest complete task-scoped diff | General recommendation |

The hardcoded `["fulfillment"]` cache removal and hardcoded strings in older modules are `Legacy`; preserve until deliberately migrated. Do not hide root causes with empty fallbacks, swallowed contract errors, or silent success.
