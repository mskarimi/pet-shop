---
title: 'Kavenegar OTP production hardening review'
type: 'adversarial implementation review'
created: '2026-08-10'
baseline_commit: '95fd268'
status: 'implemented'
---

## Scope and preserved decisions

The review retained the approved backend-owned OTP domain, provider abstraction, native-fetch Kavenegar Lookup REST transport, and `pawslandotp` template. No Kavenegar SDK, deployment, infrastructure change, or browser-to-provider path was introduced.

## Findings and scoped corrections

1. A delivery failure occurred after persistence, leaving the challenge in cooldown/rate-limit queries even though the caller received a controlled failure. The request flow now soft-deletes precisely that newly-created challenge before returning the delivery error. This fails closed for an ambiguous provider timeout: the potentially delivered code is no longer usable, and a subsequent legitimate request is not trapped behind an unsent challenge.
2. OTP consumption previously used a read followed by an unconditional update. The module now performs one conditional MikroORM `nativeUpdate` (`id` and `consumed_at is null`) and accepts exactly one affected row. A focused concurrent test proves two claim attempts produce exactly one winner.
3. Concurrent request checks were read-only. A module migration first consumes historical duplicate active rows and then adds a partial unique PostgreSQL index for one unconsumed, non-deleted challenge per phone. A uniqueness conflict is mapped to the existing cooldown response; no process-local lock is used.
4. Kavenegar success parsing now requires a documented non-empty `entries` array and numeric `return.status === 200`; malformed HTTP-200 payloads are delivery failures. Provider errors remain stable, body-free domain errors.
5. Production provider selection was hardened at both service startup and provider-factory boundaries: only `SMS_PROVIDER=kavenegar` is allowed; `dev`, `disabled`, missing provider, blank credentials/template, and unsafe timeout settings fail.
6. The canonical deployment-contract test now asserts all four OTP variables are protected runtime values, rendered into the backend Compose environment, and absent from the Storefront service block.

## Validation evidence

- `corepack pnpm --filter @petshop/backend test:unit -- otp-auth`: pass, 4 suites / 25 tests.
- `./scripts/deploy/application/test-preflight-contract.sh`: pass, including OTP runtime propagation and Storefront isolation assertions.
- `corepack pnpm --filter @petshop/backend build`: pass (the existing ts-node config-loader warning precedes the successful Medusa build).

The focused service test architecture has no disposable Medusa/PostgreSQL module harness. The concurrency test therefore asserts the exact conditional database primitive and its two-call behavior; the migration supplies the database invariant for active challenges. Full route/customer-auth integration remains covered by the existing application architecture rather than an invented test harness.
