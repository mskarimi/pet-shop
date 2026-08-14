---
title: 'Make Storefront account presentation hydration-safe'
type: 'refactor'
created: '2026-08-14'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: 'e529829d6a23759c6cbb7326f6eedbf040514294'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `HeaderAccount` and `AccountNav` treat an unresolved customer query as guest. Account pages also dehydrate the same `customers.me` key from a server customer lookup, so the server can emit guest markup while the initial client cache emits a customer identity, causing hydration warnings and a guest-to-authenticated flash.

**Approach:** Keep the HTTP-only session and server authorization intact, but make account presentation a three-state client projection of the canonical React Query customer query. SSR and first client rendering must use identical neutral markup; React Query then resolves authenticated or guest state without a Header-specific server lookup.

## Boundaries & Constraints

**Always:** Use the existing Axios/server-action customer service, `queryKeys.customers.me`, and React Query provider; distinguish loading, customer, and resolved `null`; keep Persian/RTL, existing design tokens, accessibility, OTP cart handoff, and protected server route decisions. Cancel and set the customer key to `null` only after successful logout. Preserve cache ownership in `src/queries` and retain server retrieval where it authorizes protected account routes/content.

**Ask First:** A required backend/OpenAPI change, a discovered cart ownership behavior change, or any deployment/configuration change.

**Never:** Expose/decode tokens, add an auth store/context/Zustand, add a duplicate customer request/key, use `suppressHydrationWarning`, mounted-only rendering, `window.location.reload()`, or a Header-specific server customer lookup; redesign OTP/Kavenegar or modify Production.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Hard refresh, authenticated | HTTP-only session; client query unresolved | SSR and hydration both show neutral account UI, then customer name/phone | No guest text or hydration warning |
| Hard refresh, guest | No session; client query unresolved | Neutral UI becomes the login/register link after `null` resolves | No stale identity |
| OTP success | Session established by existing server action | Invalidate/refetch canonical customer key; Header and AccountNav update | Retain current safe OTP errors/cart invalidation |
| Logout succeeds during customer request | Authenticated cache, query in flight | One mutation cancels the query and writes canonical `null`; both controls update | Old response cannot restore a customer |
| Logout fails | Server session removal rejects | Cache and authenticated presentation stay unchanged | Existing Persian safe error is shown |

</frozen-after-approval>

## Active Implementation Constraints

- Affected application: Storefront only.
- Instructions reviewed: root and Storefront `AGENTS.md`, project-rule enforcement, and Storefront Next/React/TypeScript/review skills.
- Documentation reviewed: React Query, server/client boundaries, routing, API services, RTL/responsive UI, and accessibility.
- Architecture evidence: `HeaderAccount`, `AccountNav`, and bottom navigation consume `useCustomerQuery`; `queryKeys.customers.me` is canonical; account page server prefetches currently dehydrate that same key; OTP invalidates customer/carts; logout mutation already cancels then nulls customer cache.
- Implementation constraints: no direct component requests or new global state; minimal query/UI/server-prefetch changes only; lint, TypeScript diagnostics, build, diff check, review, and available local browser validation are required.

## Code Map

- `apps/storefront/src/queries/customers.ts` -- canonical client query and logout mutation cache synchronization.
- `apps/storefront/src/modules/layout/components/header-account/index.tsx` -- desktop Header account identity presentation.
- `apps/storefront/src/modules/account/components/account-nav/index.tsx` -- profile sidebar/mobile account identity and logout control.
- `apps/storefront/src/modules/layout/components/bottom-navigation/index.tsx` -- mobile account label/href sharing the customer truth.
- `apps/storefront/src/app/(main)/account/@dashboard/(settings)/*/page.tsx` and `checkout/page.tsx` -- current server prefetch/dehydration of the canonical customer query to audit/remove only where it conflicts with neutral client presentation.
- `apps/storefront/src/app/(main)/account/layout.tsx` -- retained server-side protected-slot authorization.
- `apps/storefront/src/views/account/hooks/use-account-otp.ts` -- existing successful-login cache synchronization.

## Tasks & Acceptance

**Execution:**

- [x] `src/queries/customers.ts` -- encode/reuse the canonical customer options and expose accurate unresolved versus resolved-null behavior, retaining suitable 60-second project defaults and race-safe logout semantics.
- [x] `header-account/index.tsx`, `account-nav/index.tsx`, and `bottom-navigation/index.tsx` -- render a dimensionally stable, non-interactive, accessible neutral account placeholder while unresolved; render customer only after success and guest only after resolved `null`.
- [x] Account customer-prefetch callers -- retain existing protected-content hydration and server authorization; make shared account presentation read the neutral hydration snapshot instead of hydrated customer data.
- [x] Existing logout and OTP callers -- verify both use the shared mutation/query path; retain `router.refresh()` only for server-protected route/parallel-slot reconciliation, not Header state.
- [ ] Focused supported tests/browser procedures -- validate hard refreshes, both logout controls, login, race/failure/double-submit cycles, and anonymous-cart handoff without adding an unsupported test framework.

**Acceptance Criteria:**

- Given Header or AccountNav is SSR-rendered, when its customer query is unresolved, then server and first client markup are the same neutral UI.
- Given the canonical customer query resolves, when it returns a customer or `null`, then every account presentation consumer consistently renders authenticated or guest UI from that one key.
- Given protected account URLs are requested, when server authorization is needed, then the existing HTTP-only server check remains authoritative and is not replaced by client state.
- Given successful logout, when Header state changes, then React Query updates it without relying on `router.refresh`; any refresh remains solely for protected server slots.

## Spec Change Log

## Design Notes

Avoid treating `data === undefined` as guest. Hydrated server customer data must not seed an initial client render for shared chrome when its corresponding server chrome did not receive the same data. The neutral placeholder reserves the desktop trigger/nav-header footprint and is hidden from screen-reader announcement rather than presenting a fake interactive login state.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront lint` -- expected: no new lint failures.
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- expected: no new diagnostics relative to baseline.
- `pnpm --filter @petshop/storefront build` -- expected: build completes; report that it ignores TypeScript build errors.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- With local Storefront/Backend/PostgreSQL/Redis and `SMS_PROVIDER=dev`, use OTP login, protected hard refreshes, guest refreshes, both logout controls, a delayed customer-query race, duplicate/failing logout, repeated login/logout, and anonymous-cart handoff. Audit console and customer-request counts without exposing session values.

## Suggested Review Order

**Canonical client auth state**

- Preserve one query key while forcing the hydration snapshot to neutral.
  [`customers.ts:22`](../../../apps/storefront/src/queries/customers.ts#L22)

- Serialize concurrent logout requests and invalidate stale identity only after success.
  [`customers.ts:43`](../../../apps/storefront/src/queries/customers.ts#L43)

**Hydration-safe account presentation**

- Reserve desktop Header space without exposing an identity before hydration completes.
  [`header-account/index.tsx:39`](../../../apps/storefront/src/modules/layout/components/header-account/index.tsx#L39)

- Keep account navigation identity neutral until the canonical query snapshot advances.
  [`account-nav/index.tsx:79`](../../../apps/storefront/src/modules/account/components/account-nav/index.tsx#L79)

- Prevent profile and address content from remounting against dehydrated customer cache.
  [`profile-form.tsx:43`](../../../apps/storefront/src/views/profile/components/profile-form.tsx#L43)

- Preserve mobile account labeling without prematurely announcing sign-in.
  [`bottom-navigation/index.tsx:25`](../../../apps/storefront/src/modules/layout/components/bottom-navigation/index.tsx#L25)
