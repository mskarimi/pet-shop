---
title: 'Standalone backend migration and Kavenegar readiness'
type: 'feature'
created: '2026-08-13'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'b222fa593e632c97822a081b86bd3553600c1e75'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/backend/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Medusa migrations can only be run as a side effect of Application deployment, preventing independent, safe Kavenegar-branch validation. The existing Kavenegar delivery implementation must then be verified end-to-end and corrected where evidence finds a defect.

**Approach:** Add one supported operator migration entry point with local and production modes. Reuse the deployed `backend-migration` image, strict SSH and lock contract without deploying services; then audit the branch's OTP provider, lifecycle, configuration, API contract, and tests.

## Boundaries & Constraints

**Always:** Preserve `pnpm migration` as the canonical Medusa command; local mode loads the Backend's normal environment and only targets its configured database. Production mode must use strict-host-verified Application-VPS SSH, `/opt/pet-shop-application/runtime/.env.runtime`, `backend-migration`, `COMPOSE_PARALLEL_LIMIT=1`, the shared deployment lock, no dependencies, no retries, and safe diagnostics. Keep Kavenegar/API-key/OTP values server-only and masked; preserve canonical `+989…` identity, HMAC OTP storage, expiry, limits, one-time conditional claims, and existing Store API shapes.

**Ask First:** Execute a live Kavenegar message unless an approved configured test recipient is already discoverable; execute any pending production migration after preflight identifies it; alter production credentials, runtime files, application services, data, or public API semantics.

**Never:** Switch branches; rebuild/deploy/restart Backend, Storefront, CMS, Nginx, or Infrastructure for migration-only execution; reset/seed/drop data; bypass containers, strict SSH, locks, or topology checks; log secrets, full provider payloads, or OTPs; hand-edit the generated OpenAPI snapshot.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Local migration | Backend local dotenv/database | Runs `pnpm migration`; repeat is a no-op | Propagates command status; never seeds/resets |
| Production migration | Operator production inputs and current image | Preflights then runs one non-interactive migration container | Blocks on SSH/runtime/image/DB/lock/health failure; no retry |
| Delivery failure | Kavenegar timeout/network/provider rejection | Safe Store error; challenge cannot authenticate | No provider internals or duplicate SMS |
| OTP identity/claim | 09/98/+98 or competing verification | One canonical phone and one successful claim | Invalid/expired/reused/limited attempts stay controlled |

</frozen-after-approval>

## Active Implementation Constraints

- Affected applications: Backend plus shared deployment/README operations; Storefront is compatibility-audit only.
- Instructions reviewed: root and Backend `AGENTS.md`; deployment policy; Backend migration/testing/OpenAPI/documentation guides.
- Architecture evidence: `apps/backend/package.json` owns `pnpm migration`; `medusa-config.ts` loads the normal local dotenv. `remote/migrate-backend.sh` runs the canonical command in the production image. `run-backend-seed.sh` is the closest approved operator SSH/lock/container runner.
- Implementation constraints: add a scoped canonical operator script under `scripts/deploy`; retain existing deployment paths; use the protected runtime and current `BACKEND_MIGRATION_IMAGE_TAG`, without assuming it equals `BACKEND_IMAGE_TAG`.
- Validation: focused script preflight/contract tests where practical; local migrate twice; production preflight only unless authorized by its discovered pending migration; focused Backend tests/build; regenerated OpenAPI only if observable API behavior changes; `git diff --check`.

## Code Map

- `scripts/deploy/run-backend-migration.sh` -- new operator-facing local/production dispatcher, modelled on the seed runner.
- `scripts/deploy/application/remote/migrate-backend.sh` -- canonical container command/timeout; extend only for reusable preflight if needed.
- `scripts/deploy/application.sh`, `scripts/deploy/application/remote-deploy.sh` -- source of strict SSH, locking, runtime, health, tag, and migration semantics; retain compatibility.
- `compose.production.yml`, `apps/backend/Dockerfile` -- migration service/image contract.
- `README.md`, `docs/deployment/{application-vps,docker,environment-inventory}.md` -- canonical operational documentation, updated only where ownership requires it.
- `apps/backend/src/modules/otp-auth/**`, Store routes/OpenAPI, and Storefront OTP caller -- Kavenegar audit surface.

## Tasks & Acceptance

**Execution:**
- [x] `scripts/deploy/run-backend-migration.sh` and focused shell tests -- implement `--local` and `--production` with explicit preflight, protected non-secret output, locking, current-image resolution, noninteractive execution, and status propagation.
- [x] `README.md` and canonical deployment documentation -- publish only validated commands, environment/sudo boundaries, non-goals, and failure behavior.
- [x] `apps/backend/src/modules/otp-auth/**` and tests -- audit full provider/request/verification/configuration flow; implement only evidence-backed fixes and regression tests.
- [x] `apps/backend/src/api/openapi.ts` and generated snapshot only if necessary -- verify API compatibility and regenerate from a running backend for any observable change.

**Acceptance Criteria:**
- Given a configured local Backend, when the local command runs twice, then both commands use the canonical migration command, neither seeds/resets data, and both return the underlying outcome.
- Given approved production inputs and a current migration image, when production mode runs, then exactly one protected, locked migration container executes without a build, service rollout, or unrelated Compose reconciliation.
- Given missing/unsafe production state, when production mode preflights, then it exits before a database mutation and reveals no secret.
- Given Kavenegar request and verification paths, when valid, invalid, provider-failure, resend, expiry, and competing/reused-code cases are tested, then authentication remains backend-owned, secret-safe, and single-use.

## Spec Change Log

- Review findings: production preflight lacked authenticated database/post-run health checks, local mode could inherit production DB variables, resend could invalidate a delivered code during provider outage, and IP verification limits counted requests rather than verifications. Hardened the runner; serialized request/verification paths through PostgreSQL advisory locks; preserved a prior delivered code until replacement delivery succeeds; added forward migrations for safe replacement state and independently persisted verification-attempt limits. Keep the canonical container migration command and provider boundary.

## Design Notes

Production should follow the seed runner's operator-to-Application SSH boundary but must not be a copy of deployment. Its remote procedure can validate Compose/runtime/image and service health, take `/opt/pet-shop-application/deploy.lock`, then execute the already-built tagged `backend-migration` service with `--no-deps -T`; it must not call `build`, `up`, bootstrap, or seeds.

## Verification

**Commands:**
- `./scripts/deploy/run-backend-migration.sh --local` (twice) -- expected: canonical local migration succeeds/no-ops with no seed/reset.
- `./scripts/deploy/run-backend-migration.sh --production --preflight-only` -- expected: strict remote gates pass without mutation.
- `pnpm --filter @petshop/backend test:unit -- otp-auth` -- expected: provider and OTP lifecycle regression coverage passes.
- `pnpm --filter @petshop/backend build` -- expected: Medusa backend build succeeds.
- `git diff --check` -- expected: no whitespace errors.

## Suggested Review Order

**Standalone migration safety**

- Operator entry point isolates local mode and gates production execution.
  [`run-backend-migration.sh:18`](../../scripts/deploy/run-backend-migration.sh#L18)

- Production gate shares deployment security without becoming a deployment.
  [`run-backend-migration.sh:72`](../../scripts/deploy/run-backend-migration.sh#L72)

- README documents tested commands, authority boundaries, and failure behavior.
  [`README.md:71`](../../README.md#L71)

**OTP lifecycle hardening**

- PostgreSQL advisory locks serialize resend and verification decisions across processes.
  [`service.ts:158`](../../apps/backend/src/modules/otp-auth/service.ts#L158)

- Replacement delivery preserves the previous usable OTP until provider confirmation.
  [`service.ts:172`](../../apps/backend/src/modules/otp-auth/service.ts#L172)

- Conditional claim compares expiration against now, enforcing one-time verification.
  [`service.ts:111`](../../apps/backend/src/modules/otp-auth/service.ts#L111)

- Kavenegar transport adapts identity only at the provider boundary.
  [`sms-provider.ts:27`](../../apps/backend/src/modules/otp-auth/providers/sms-provider.ts#L27)

- Forward migration removes the incompatible one-active-row constraint.
  [`Migration20260813000000.ts:3`](../../apps/backend/src/modules/otp-auth/migrations/Migration20260813000000.ts#L3)

**Regression evidence**

- Lifecycle tests cover resend ordering, delivery failure, and rate-limit ordering.
  [`otp-request-lifecycle.unit.spec.ts:26`](../../apps/backend/src/modules/otp-auth/__tests__/otp-request-lifecycle.unit.spec.ts#L26)

- Verification tests cover valid, invalid, expired, consumed, and competing claims.
  [`otp-verification-lifecycle.unit.spec.ts:39`](../../apps/backend/src/modules/otp-auth/__tests__/otp-verification-lifecycle.unit.spec.ts#L39)

- IP throttling uses durable verification-attempt records rather than OTP request rows.
  [`otp-verify-rate-limit.unit.spec.ts:8`](../../apps/backend/src/modules/otp-auth/__tests__/otp-verify-rate-limit.unit.spec.ts#L8)
