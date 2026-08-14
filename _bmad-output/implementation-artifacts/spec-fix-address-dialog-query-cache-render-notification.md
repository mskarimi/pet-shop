---
title: 'Fix address dialog query-cache render notification'
type: 'bugfix'
created: '2026-08-14'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'd53183dbc33f3ce56b6c2633d99a890dc230a714'
context:
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/data/data-fetching.md'
  - '{project-root}/apps/storefront/docs/ui/forms-and-validation.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Rendering the always-mounted add-address dialog calls `useProvincesQuery` while closed. Although `locations.ts:10` declares only a location query, its creation emits a React Query cache event. `HeaderAccount` subscribes through `useCustomerAuthState` to the complete `QueryCache`, so that event asks React to update `HeaderAccount` while `AddressFormDialog` is rendering and produces the confirmed warning.

**Approach:** Keep location hooks declarative and customer query ownership canonical. Narrow `useCustomerAuthState` to consume the result of the canonical `['customers', 'me']` query, removing the global cache subscription that turns unrelated query-cache activity into HeaderAccount updates.

## Boundaries & Constraints

**Always:** Preserve the same-origin `/api/app/customer/me` client-auth flow, the canonical `['customers', 'me']` key, server-only protected retrieval, query-key conventions, address mutation invalidation after successful mutations only, React Hook Form/Radix behavior, Persian RTL UI, and existing create/edit/cancel semantics. Run local-only validation and keep the change minimally scoped.

**Ask First:** Stop for direction if reproducing authenticated browser flows requires changing local data, credentials, or configuration beyond the existing local development setup.

**Never:** Do not suppress console warnings, introduce another auth store/context, mutate React Query cache during dialog render, move location effects blindly, alter the production environment, or change unrelated address/auth APIs.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Closed add dialog mount | `/account/addresses` has an authenticated hydrated customer | Location query construction must not notify HeaderAccount; customer query value remains unchanged | Existing query loading/error presentation remains intact |
| Open/add/change province | User opens dialog and selects a province | Province event clears city; city query is enabled only for the selected province | Existing location error/retry UI remains usable |
| Edit target change | Open address A, close, open address B | Existing effect-based location hydration resolves each address without render-time setters | Preserve reselect-required state for unmatched locations |
| Address mutation | Create/update/delete succeeds | Only success invalidates `['customers', 'me']`; HeaderAccount updates afterward | Failure/cancel leaves customer cache and address state unchanged |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/queries/locations.ts` -- line 10 constructs the provinces React Query observer; it contains no setter/cache write.
- `apps/storefront/src/views/addresses/components/address-form-dialog/use-address-location-selection.ts` -- line 70 calls the declarative provinces query during dialog render; its location hydration setters run only in effects and user handlers.
- `apps/storefront/src/views/addresses/components/address-form-dialog/index.tsx` -- line 59 invokes the hook in the always-mounted dialog.
- `apps/storefront/src/queries/customers.ts` -- `useCustomerAuthState` calls the canonical customer query but also subscribes to the whole query cache via `useSyncExternalStore`; this is the cross-component notification path.
- `apps/storefront/src/views/addresses/hooks/use-address-mutations.ts` -- customer invalidation is correctly limited to mutation `onSuccess` and must remain so.
- `apps/storefront/src/modules/layout/components/header-account/index.tsx` -- HeaderAccount consumer whose update React reports.

## Tasks & Acceptance

**Execution:**

- [x] `apps/storefront/src/queries/customers.ts` -- return the canonical customer query's data from `useCustomerAuthState` and remove the full-`QueryCache` subscription/import -- isolate HeaderAccount from unrelated cache notifications while preserving the public hook and neutral hydration value.
- [x] `apps/storefront/src/queries/customers.ts` and address callers -- inspect all `useCustomerAuthState` consumers and query/mutation callers -- ensure `undefined`, `null`, authenticated data, and success-only invalidation keep their current behavior.
- [x] Local browser and query audit -- reproduce the pre-change warning with an authenticated local session if available, then run the full direct load, reload, client-navigation, dialog, province/city, create/edit/cancel matrix after the change -- prove no customer-cache write or refetch loop occurs at dialog render/open.

**Acceptance Criteria:**

- Given HeaderAccount is mounted, when AddressFormDialog creates location query observers during direct load, hard refresh, or client navigation, then React emits no cross-component render-update warning and `['customers', 'me']` is not written or invalidated.
- Given an authenticated user opens, closes, and reopens create/edit address dialogs, when location data resolves or a province is selected, then form state is synchronized only by effects/events and province/city controls remain correct.
- Given an address create/update/delete succeeds, when its mutation completes, then the existing `['customers', 'me']` invalidation still refreshes relevant customer/address UI; cancellation and failure do not cause a customer cache mutation.

## Spec Change Log

## Design Notes

The location hook does not currently execute a state/cache mutation in its render body: `useQuery` observer construction is the initiating cache event, while its `setSelected*` calls are in effects and handlers. The correction belongs at the broad subscriber, not by disabling or deferring location queries. Returning `useCustomerQuery().data` retains React Query's query-specific observer subscription and preserves its `undefined` hydration/loading state plus `null` unauthenticated state.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront exec eslint src/queries/customers.ts` -- expected: no new diagnostics.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- expected: compare any diagnostics against the pre-change baseline.
- `pnpm --filter @petshop/storefront lint` -- expected: only the documented unrelated dashboard `Spinner` baseline issue, if still present.
- `pnpm --filter @petshop/storefront build` -- expected: succeeds as far as repository baseline permits; note that it is not TypeScript validation.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Use the existing local browser/backend only to inspect direct `/account/addresses`, reload, profile-to-addresses navigation, create/edit/cancel, HeaderAccount, React Query cache, network traffic, and the unfiltered console.

## Suggested Review Order

- Retains the canonical customer observer while eliminating unrelated cache-event notifications.
  [`customers.ts:34`](../../apps/storefront/src/queries/customers.ts#L34)
