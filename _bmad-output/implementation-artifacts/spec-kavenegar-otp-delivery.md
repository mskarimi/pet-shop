---
title: 'Kavenegar OTP delivery'
type: 'feature'
created: '2026-08-10'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'c0282eddfd40df7d94985786d6dfcdb361836fcf'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/backend/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The existing backend-owned OTP authentication flow persists and verifies six-digit ASCII OTPs safely, but delivery is limited to a development console provider or intentional disablement. Production requires a real SMS transport without moving any authentication authority to the provider.

**Approach:** Keep `otp-auth` as the owner of validation, persistence, expiry, request limits, attempts, consumption, customer identity, and token creation. Replace the provider selection contract with a small `OtpDeliveryProvider` abstraction, adding a native-fetch Kavenegar Verify Lookup REST client/provider selected only by production-safe configuration.

## Boundaries & Constraints

**Always:** Use the canonical `+989…` backend phone normalization; persist the HMAC-hashed six-digit code before sending; run cooldown and per-phone/IP request limits before generating/sending; preserve expiry, attempts, and single-use verification. Use Kavenegar `POST /v1/{API-KEY}/verify/lookup.json` with form values `receptor`, `token`, and configured `template`. Treat the complete URL, API key, and OTP as secrets; log only masked phone and safe provider metadata. Map all provider failures to the existing controlled Store API error. Keep local/test console behavior and never call Kavenegar from Storefront.

**Ask First:** Deploy, provision, rotate, or enter a live Kavenegar credential; change the existing OTP lifetime/limits/identity format; add a database delivery-state migration; add browser WebOTP permission handling.

**Never:** Use the Kavenegar SDK; create/modify its template; add a parallel authentication flow, provider retry loop, frontend credential, new infrastructure service, or production OTP logging; deploy as part of this work.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Production delivery | `OTP_SMS_PROVIDER=kavenegar`, valid runtime configuration, normalized mobile | Hash and persist code, POST lookup with configured `pawslandotp`, then success response | No OTP/API key/full URL logged |
| Rejected request | Invalid phone, active cooldown, or exceeded request window | No OTP generated, persisted, or sent | Existing Persian 400/429 response |
| Kavenegar failure | Timeout/network/non-2xx/malformed payload | Persisted challenge is not reported as sent; Store API returns controlled delivery failure | Safe provider-status/phone logging only; no automatic retry |
| Missing production config | Kavenegar selected with blank key/template/invalid provider | Backend startup fails clearly | Local console mode remains credential-free |
| Verify | Valid/invalid/expired/consumed code | Preserve current JWT/customer creation path only for valid, unconsumed, unexpired code | Existing attempt limit, expiry, and single-use errors |

</frozen-after-approval>

## Active Implementation Constraints

- Affected applications: Backend implementation/config/docs; Storefront audited independently and changed only if its existing OTP primitive lacks standard autofill attributes.
- Architecture evidence: request/verify routes are thin adapters; `OtpAuthService` owns state; `otp_challenge` stores hash/expiry/attempts/consumption; `SmsProvider` is the existing seam; Storefront uses a server action plus React Query mutations.
- Contract/deployment: external Store API shape stays stable; update backend OpenAPI descriptive delivery behavior only if observable; regenerate the snapshot only from a running backend; update the protected Application runtime allowlist, Compose backend environment, and canonical environment inventory.
- Validation: focused mocked client/provider/service tests; backend unit/build; Storefront lint/build only if source changes; runtime-env validation fixture/manual render without secrets; `git diff --check` and secret-pattern review.

## Architecture Decision

**Paradigm:** backend-owned OTP domain with an outbound transport adapter.

```txt
Storefront → existing Medusa Store route → OtpAuthService
                                        ├→ otp_challenge (hash/TTL/attempts)
                                        └→ OtpDeliveryProvider → Kavenegar REST client
```

- `AD-1 [ADOPTED]`: `otp-auth` exclusively owns code generation, persistence, validation, expiry, resend/rate control, attempt control, consumption, customer identity, and JWT/session behavior.
- `AD-2`: `OtpDeliveryProvider` carries normalized `phone` and generated `code`; Kavenegar is a transport only. The client is native `fetch`, typed, abortable, validates response shape, and maps safe error kinds.
- `AD-3`: `OTP_SMS_PROVIDER=console` is local/test safe; `kavenegar` is production. `KAVENEGAR_API_KEY` and `KAVENEGAR_OTP_TEMPLATE=pawslandotp` are backend-only protected runtime inputs. Kavenegar SDK is rejected: the REST surface is small, avoids a stale dependency, permits direct timeout/error/secret control, tests cleanly, and preserves vendor replaceability.
- `AD-4`: No automatic provider retry. A failed/ambiguous delivery returns controlled failure and existing cooldown/resend policy controls the next attempt.

## Code Map

- `apps/backend/src/modules/otp-auth/service.ts` -- OTP lifecycle, service-level configuration, limits, persistence, and delivery call.
- `apps/backend/src/modules/otp-auth/providers/sms-provider.ts` -- existing delivery seam/local console behavior; location for compatible factory evolution.
- `apps/backend/src/modules/otp-auth/{providers,kavenegar}.ts` -- new REST client/provider/error contracts and focused tests, placed only as the existing module structure supports.
- `apps/backend/src/api/store/auth/otp/{request,verify}/route.ts` -- existing public adapters; no direct provider call.
- `apps/backend/src/api/openapi.ts`, `apps/storefront/openapidoc.json` -- public contract/document snapshot.
- `compose.production.yml`, `scripts/deploy/application/runtime-env.mjs`, `.env.production.example`, `apps/backend/.env.template`, `docs/deployment/environment-inventory.md` -- backend-only protected runtime contract.
- `apps/storefront/src/views/account/components/otp-auth-form.tsx` -- existing controlled OTP UI; candidate only for `autoComplete="one-time-code"` and numeric-input props.

## Tasks & Acceptance

**Execution:**
- [x] Implement typed Kavenegar POST Lookup client, response/error validation, AbortController timeout, and secret-safe error surface; unit test success, non-2xx, malformed response, timeout, and network failure.
- [x] Evolve the current provider factory to explicit `console`, `disabled`, and `kavenegar` modes; wire configured template/key/timeout, masked structured logs, and controlled `OtpDeliveryError` mapping through `OtpAuthService` without changing verification ownership.
- [x] Add strict startup configuration validation and protected production runtime propagation; replace obsolete generic SMS variables without values/credentials in examples or docs.
- [x] Preserve request ordering and current protection; existing phone/format protections and backend-owned expiry, invalid-code, attempts, and consumption behavior are unchanged. Focused delivery tests cover success/failure; atomic single-use consumption remains deferred as a pre-existing race.
- [x] Add standard OTP autofill/numeric attributes only if the primitive supports them without a custom WebOTP flow; preserve Persian error presentation and server-action/React Query architecture.
- [x] Review OpenAPI for observable behavior (no external request/verify contract change), document the canonical deployment contract and safe local/live validation, then run scoped checks and a secret/diff review.

**Acceptance Criteria:**
- Given production selects Kavenegar with complete protected configuration, when a request passes existing abuse checks, then the backend persists a verifiable challenge and sends one REST Lookup request using its normalized phone, ASCII code token, and configured template.
- Given delivery cannot be confirmed, when the request route completes, then it returns the existing controlled delivery error, never success, and logs no secret/OTP/full Kavenegar URL.
- Given console/test mode, when credentials are absent, then local OTP development remains usable and production rejects console/disabled or incomplete Kavenegar configuration.
- Given an existing OTP response/verification consumer, when this change ships, then the public request/verify shapes and backend-only verification behavior remain compatible.

## Design Notes

The current challenge schema intentionally has no delivery-state field. The smallest safe sequence is retain `persist → send → return success`; delivery failure never returns a sent result, and a persisted unsent code cannot authenticate without possession. Introducing status state would require migration plus resend semantics and is deferred pending an evidenced need.

## Verification

**Commands:**

- `pnpm --filter @petshop/backend test:unit -- otp-auth` -- expected: mocked Kavenegar/provider and existing OTP tests pass.
- `pnpm --filter @petshop/backend build` -- expected: backend compiles/builds.
- `pnpm --filter @petshop/storefront lint && pnpm --filter @petshop/storefront build` -- expected: only if the form changes.
- `node scripts/deploy/application/runtime-env.mjs <redacted fixture>` -- expected: Kavenegar production mode rejects missing required runtime values.
- `git diff --check` -- expected: no whitespace errors.

## Suggested Review Order

**OTP ownership and delivery boundary**

- Preserve the existing rate-limit → persist → deliver lifecycle.
  [service.ts:109](../../apps/backend/src/modules/otp-auth/service.ts#L109)

- Keep provider failures controlled and logs limited to masked metadata.
  [service.ts:272](../../apps/backend/src/modules/otp-auth/service.ts#L272)

- Select production Kavenegar only with complete startup configuration.
  [service.ts:286](../../apps/backend/src/modules/otp-auth/service.ts#L286)

**Kavenegar REST transport**

- Use one abortable form-encoded Lookup POST with no automatic retry.
  [kavenegar-client.ts:88](../../apps/backend/src/modules/otp-auth/providers/kavenegar-client.ts#L88)

- Keep Kavenegar isolated behind the existing SMS provider seam.
  [sms-provider.ts:36](../../apps/backend/src/modules/otp-auth/providers/sms-provider.ts#L36)

**Production contract and user experience**

- Pass protected Kavenegar configuration to Backend and migration containers only.
  [compose.production.yml:9](../../compose.production.yml#L9)

- Validate provider, template, key, and bounded timeout before rendering runtime.
  [runtime-env.mjs:93](../../scripts/deploy/application/runtime-env.mjs#L93)

- Document secret scope and safe local/live validation paths.
  [environment-inventory.md:27](../../docs/deployment/environment-inventory.md#L27)

- Enable platform OTP autofill while retaining manual numeric entry.
  [otp-auth-form.tsx:239](../../apps/storefront/src/views/account/components/otp-auth-form.tsx#L239)

**Focused tests**

- Mock success, provider failures, malformed responses, network errors, and timeout.
  [kavenegar-client.unit.spec.ts:12](../../apps/backend/src/modules/otp-auth/__tests__/kavenegar-client.unit.spec.ts#L12)
