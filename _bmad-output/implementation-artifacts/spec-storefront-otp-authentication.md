---
title: 'Restore Storefront OTP authentication'
type: 'feature'
created: '2026-08-13'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'f7a7832'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The account OTP screen is present and rendered for unauthenticated customers, but its transport is a legacy server-action wrapper rather than the Storefront's canonical API-service boundary. It relies on raw backend messages, lacks explicit no-retry mutation policy and client query invalidation, so it does not fully meet the hardened OTP contract or required recovery UX.

**Approach:** Preserve the existing account screen, HTTP-only cookie/session handoff, cart transfer, callback redirect, and 120-second UI. Move request/verify calls to the shared Axios service layer, retain server-only post-verification orchestration, make mutation retry policy explicit, and map verified backend error codes to safe Persian recovery states.

## Boundaries & Constraints

**Always:** Match checked-in OpenAPI and backend route contracts: JSON `POST /store/auth/otp/request` `{phone}` and `POST /store/auth/otp/verify` `{phone,otp}`; six ASCII digits; API error envelope `{success:false,code,message}`. Keep provider agnostic; accept normal `09xxxxxxxxx` input after digit normalization; use Axios services + React Query; preserve HTTP-only `_medusa_jwt`, customer cache-tag revalidation, anonymous-cart transfer, and sanitized relative `callbackUrl`; use i18next Persian copy, RTL, shared primitives, accessibility, and 120-second resend UX. Disable automatic retries for both mutations.

**Ask First:** Any backend/OpenAPI contract change, provider configuration, production environment/VPS/deployment/migration, or change to authentication/cart ownership.

**Never:** Send a live SMS; use production backend/configuration; expose JWT/provider/OTP internals; add browser token storage, direct UI `fetch`, a duplicate API layer, automatic SMS retry, or unrelated auth/cart/checkout redesign.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Request | Valid `09…` phone | Send one request, then reveal OTP, clear code, show success status and begin 120s countdown | Pending request/resend controls are disabled; no retry |
| Verify | Current phone + valid six digits | Store server-only cookie, revalidate/transfer cart, refresh and return to safe callback or account | Invalidate customer/cart client queries before navigation |
| Invalid code | `OTP_INVALID` | Retain OTP step/code-entry recovery | Localized inline alert |
| Expired/consumed | `OTP_EXPIRED` or `OTP_CONSUMED` | Retain phone and guide new request | Clear entered code and enable recovery/resend appropriately |
| Limits | cooldown/request/attempt code or 429 | Keep UI usable without request retry | Localized throttle message |
| Transport | network/5xx/delivery unavailable | Keep active step and safe generic feedback | Never reveal provider/raw Axios details |

</frozen-after-approval>

## Active Implementation Constraints

- Affected application: Storefront only. Backend was inspected as contract authority; no defect was proven.
- Instructions/docs: root and Storefront `AGENTS.md`; API services, React Query, errors, routing/server-client, forms, i18n/RTL, responsive, accessibility, and testing guides.
- Pattern evidence: `src/lib/api/client.ts` is the shared Axios client; service methods live under `src/lib/api/services`; query keys are in `src/queries/keys.ts`; existing OTP server action owns cookie/revalidate/transfer orchestration; form already reuses `Input`, `Button`, and `InputOTP`.

## Code Map

- `apps/storefront/src/views/account/components/otp-auth-form.tsx` -- current controlled two-step UI, callback guard, timer, and form feedback.
- `apps/storefront/src/views/account/hooks/use-account-otp.ts` -- request/verify React Query mutations.
- `apps/storefront/src/views/account/services/index.ts` -- current server-only session/cart orchestration; retain only that responsibility or relocate narrowly.
- `apps/storefront/src/views/account/types/index.ts` and `constants/index.ts` -- OTP contract/UI constants.
- `apps/storefront/src/lib/api/services/*` and `index.ts` -- canonical Axios service placement/export.
- `apps/storefront/src/queries/keys.ts` -- customer/cart query keys to invalidate after sign-in.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- localized OTP status/error copy.

## Tasks & Acceptance

**Execution:**
- [x] Add/reuse a typed OTP domain service under `src/lib/api/services`, via shared `apiPost`, exact OpenAPI shapes, and normalized `ApiError` propagation.
- [x] Narrow the server-only verify completion action to invoke the compatible service/result then set the HTTP-only token, revalidate customer cache, and transfer the active cart without exposing a token client-side.
- [x] Update account mutations with `retry: false`; after verify success invalidate `queryKeys.customers.me` and `queryKeys.carts.all` while retaining current server cache behavior.
- [x] Update the existing OTP form to map exact OTP/rate errors to translation keys, safely reset/recover for expired/consumed codes, announce request/resend success, and retain one correct timer through rerenders/unmount/navigation.
- [x] Extend `accountOtp` translations for success/error/recovery states; retain Persian/RTL labels, LTR phone/code input, associated inline alerts/status, focus, and disabled pending controls.
- [x] Run local backend with `SMS_PROVIDER=dev` and fixed/debug local code only; complete browser validation at mobile, tablet, and desktop, including error/resend/duplicate/network cases; run lint/build/diff checks and required code review.

**Acceptance Criteria:**
- Given a valid local phone and fixed development OTP, when the account flow completes, then the authenticated account UI renders and a safe callback destination is retained.
- Given a request/resend mutation is pending or React Query defaults change, when a user rapidly activates it, then exactly one mutation executes and no automatic retry occurs.
- Given each documented OTP code, when the backend returns it, then the form gives the matching Persian recovery feedback without raw backend/provider information.
- Given a local anonymous cart exists, when OTP verification succeeds, then existing cart transfer and relevant customer/cart refresh paths continue to run.

## Design Notes

The backend returns a JWT but does not set browser authentication itself. The existing server action is consequently retained for the server-only cookie and transfer work; Axios request/response handling moves to the canonical client service. This avoids introducing client-accessible token storage while conforming calls to the Storefront service boundary.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: passes.
- `pnpm --filter @petshop/storefront build` -- expected: passes; report that it ignores TypeScript build errors.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Against local backend configured with `SMS_PROVIDER=dev` and its approved fixed/debug code: request, verify/authenticated UI, invalid phone, invalid/expired/consumed/throttled errors, resend/countdown, duplicate click, safe network error, callback, and responsive RTL layouts at phone/tablet/desktop.

## Suggested Review Order

**OTP interaction safety**

- Maps hardened errors and synchronously prevents request/verify/resend races.
  [otp-auth-form.tsx:24](../../apps/storefront/src/views/account/components/otp-auth-form.tsx#L24)

- Keeps post-auth navigation local and resilient to cart-transfer failure.
  [index.ts:63](../../apps/storefront/src/views/account/services/index.ts#L63)

**Transport and state**

- Defines the provider-agnostic Axios contract at the canonical service boundary.
  [auth.ts:1](../../apps/storefront/src/lib/api/services/auth.ts#L1)

- Disables mutation retries and refreshes customer/cart query state after sign-in.
  [use-account-otp.ts:35](../../apps/storefront/src/views/account/hooks/use-account-otp.ts#L35)

**Recovery copy**

- Supplies Persian request, resend, and hardened-error feedback.
  [common.json:571](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L571)
