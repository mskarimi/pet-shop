---
title: 'Synchronize Storefront logout auth state'
type: 'bugfix'
created: '2026-08-14'
status: 'in-progress'
review_loop_iteration: 0
baseline_commit: 'db557e47afd5c52a389a0b5c8069f50a2862ff09'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Following OTP login, the Header shows the customer correctly, but logout can leave its customer details visible until a later refresh or navigation. This makes the visible client state disagree with the HTTP-only server session.

**Approach:** Preserve the existing server-side logout/session model and Header design. After a successful server logout, immediately clear the existing canonical customer query state, cancel any matching in-flight request, close the account menu, and refresh the App Router server tree so both client and server state become guest state.

## Boundaries & Constraints

**Always:** Work primarily in `apps/storefront`; retain `_medusa_jwt` as HTTP-only/server-only; use the shared server action and the existing `queryKeys.customers.me`; use React Query rather than a second auth store; keep the Header and Persian/RTL UI intact; preserve existing cart semantics; update UI only after successful logout; prevent stale customer responses from restoring the account menu; use safe localized error feedback if the existing action can fail.

**Ask First:** A verified backend logout/session failure, a changed API/OpenAPI contract, cart ownership/clearance behavior change, or any production/deployment/configuration change.

**Never:** Redesign OTP, add localStorage/browser tokens, create an auth context/store, change Kavenegar/backend OTP architecture, mutate production infrastructure/configuration, or use a hard browser reload as the normal synchronization method.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Basic logout | Authenticated Header, click logout | Server session removal succeeds; Header switches to the existing guest link immediately | Disable duplicate activation while pending |
| In-flight customer fetch | `customers.me` request outstanding when logout starts | Matching request is cancelled and cannot overwrite guest cache | Guest cache remains `null` after cancellation/error |
| Server/logout failure | Server action rejects before session removal | Authenticated Header/customer state remains truthful | Existing/new safe Persian feedback, no raw transport error |
| Open menu / protected route | Account menu open or on account route | Menu closes; refreshed server slots render login/redirect according to current route conventions | No redirect loop or customer details remain |
| Repeat login/logout | Customer A logout, customer B login/logout | Current customer alone is rendered; no prior details resurrect | Preserve OTP flow and cart handoff |

</frozen-after-approval>

## Active Implementation Constraints

- Affected application: Storefront only unless local evidence proves a backend defect.
- Instructions reviewed: root and Storefront `AGENTS.md`, project-rule enforcement policy, and no nested file instructions exist for the current Header/data/query files.
- Documentation reviewed: storefront API services, React Query, server/client boundaries, routing, errors, accessibility, and testing guidance.
- Architecture evidence: Header reads `useCustomerQuery` using `queryKeys.customers.me`; `retrieveCustomer` is a server action that reads the HTTP-only cookie; `signout` removes the cookie/revalidates tags and redirects, but the client caller currently has no query-cache synchronization.
- Decision: use the canonical query key/cache and Next router refresh; no service endpoint change or new client authentication abstraction.

## Code Map

- `apps/storefront/src/modules/layout/components/header-account/index.tsx` -- derives authenticated versus guest Header only from the canonical customer query.
- `apps/storefront/src/modules/layout/components/header-account/user-account-popover.tsx` -- interactive logout control and account-menu open state; current caller of `signout`.
- `apps/storefront/src/lib/data/customer.ts` -- server logout action, cookie removal, cache-tag revalidation, and current cart-cookie behavior.
- `apps/storefront/src/lib/data/cookies.ts` -- server-only HTTP-only auth cookie helpers.
- `apps/storefront/src/queries/keys.ts` and `apps/storefront/src/queries/customers.ts` -- sole customer key/query owner.
- `apps/storefront/src/app/(main)/account/layout.tsx` -- server-side protected-slot decision that must see the deleted cookie after refresh.

## Tasks & Acceptance

**Execution:**

- [ ] `apps/storefront/src/modules/layout/components/header-account/user-account-popover.tsx` -- make logout await the existing server action, then cancel and explicitly set the canonical customer query to unauthenticated only on success; close the popover and invoke the established App Router refresh/navigation behavior.
- [ ] `apps/storefront/src/lib/data/customer.ts` -- adjust only if the current server action needs a typed success/failure result to let the client distinguish successful cookie removal from server failure; retain its session, cache-tag, and cart contract unless browser evidence proves otherwise.
- [ ] Relevant existing test/support path, if one exists after inspection -- add focused coverage for success, rejection, and in-flight customer-query race without inventing an unsupported test framework; otherwise document manual local-browser evidence.
- [ ] Perform local browser validation using the dev SMS provider: inspect request outcomes without exposing cookie/token values, verify protected account state, cart behavior, repeat cycle, navigation/back-forward, and a deliberate customer-query race.

**Acceptance Criteria:**

- Given an authenticated OTP customer, when logout succeeds, then the Header displays the existing guest state without a manual refresh.
- Given a `customers.me` request began before logout, when it resolves after logout, then it cannot reinsert authenticated customer data.
- Given logout succeeds on an account-protected route, when the router refreshes, then the server account layout presents its existing unauthenticated route/slot outcome with no stale protected content.
- Given logout fails before session removal, when the failure is presented, then the Header remains authenticated and no raw Axios/backend details are exposed.
- Given anonymous cart, OTP login, and logout, when auth state changes, then the cart follows the pre-existing documented application semantics and is neither unexpectedly duplicated nor cleared by the client cache operation.

## Design Notes

The Header itself has no duplicated local customer snapshot: it renders `useCustomerQuery()` directly. Its 60-second-stale canonical query is retained across the redirect initiated by the server action, which explains the stale Header. Clearing it to `null` supplies an immediate guest render; cancelling first prevents a pre-logout response from overwriting that result. A router refresh is still required after successful cookie removal so server-rendered account slots observe the new request cookie state.

## Verification

**Commands:**

- `pnpm --filter @petshop/storefront lint` -- expected: no new lint failures.
- `pnpm --filter @petshop/storefront build` -- expected: build completes; explicitly record that Next is configured to ignore TypeScript build errors.
- A baseline/current TypeScript diagnostic command, if available without adding dependencies -- expected: no new errors relative to baseline; do not treat build as typecheck.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**

- Local Storefront + local Medusa with `SMS_PROVIDER=dev`: OTP login/logout, navigation, open-menu logout, protected profile/checkout route logout, repeat cycle, request race, back/forward, and anonymous-cart handoff. Confirm a post-logout authenticated customer request is unauthenticated/null without disclosing cookie/token values.
