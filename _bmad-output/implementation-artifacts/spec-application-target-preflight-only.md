---
title: 'Application target preflight-only deployment safety'
type: 'feature'
created: '2026-08-22'
status: 'done'
review_loop_iteration: 0
baseline_commit: '4aeddc2f58b9922bf74eef29a3a977a6f5cfe872'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/docs/deployment/application-vps.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `--preflight-only` is accepted only for Storefront, even though Backend and CMS need the same safe, production-grade admission check before their scoped deployments. Existing reporting also lacks target-aware resource diagnostics and does not exercise target dependencies prior to the preflight exit.

**Approach:** Extend the canonical local and remote Application deployers so Backend, CMS, and Storefront share one fail-closed preflight contract, then add bounded read-only dependency diagnostics per selected target and focused shell contracts.

## Boundaries & Constraints

**Always:** Accept exactly `backend`, `cms`, and `storefront` with `--preflight-only`; retain `full` rejection. Preserve `COMPOSE_PARALLEL_LIMIT=1`, strict SSH, source/ref validation, lock/active-work detection, Application-only topology, private Infrastructure-only routing, read-only UFW inspection, secret redaction, and existing 1024 MiB/8192 MiB safeguards. The local wrapper must invoke the existing remote preflight runner directly without staging a bundle; that runner reads only the existing checkout, protected runtime, lock, Docker metadata, and running containers, and blocks if any is absent, dirty, ambiguous, or unverifiable. Report selected target, available memory, disk, and bounded `docker stats --no-stream` usage before target admission and the preflight success exit. Run target diagnostics only after the universal checks and before that exit: Backend checks protected inputs plus authenticated private Redis and Medusa Redis configuration; CMS checks protected inputs plus private PostgreSQL and MinIO connectivity. Each is bounded and read-only. Preflight-only may use only already-present, pinned diagnostic images or already-running application containers for bounded read-only checks; its MinIO bucket-isolation request must not create a Docker container. It must never trigger an implicit Docker image pull. If a required diagnostic image is absent, it must fail closed with a target-specific message before changing runtime state.

**Ask First:** Any change to minimum resource thresholds, production environment schema, private-network topology, Docker image lifecycle, or normal deployment/migration/bootstrap/seed behavior.

**Never:** Change Infrastructure deployers; provision local PostgreSQL/Redis/MinIO; mutate UFW; build, pull, prune, remove, or otherwise mutate Docker images or caches during preflight-only execution; run Medusa/Strapi migration or initialization; bootstrap Store/sales-channel/publishable keys; create/reset Admins; run seeds; activate/reconcile services or Nginx; write protected runtime/release state; run health checks; kill/restart unrelated processes; reveal secrets.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Accepted preflight | `backend`, `cms`, or `storefront` plus `--preflight-only` | Runs universal checks, resource report, selected target diagnostic, and exits 0 before deployment mutation | Blocks immediately on any failed prerequisite |
| Invalid scope | `full --preflight-only` | Does not invoke SSH/deployer work | Explains only Backend, CMS, and Storefront are supported |
| Low resources | Any supported target with memory <1024 MiB or disk <8192 MiB | Shows target-aware diagnostics before normal deployment work | Fails closed; no build, migration, activation, or cleanup |
| Missing diagnostic image | Required pinned diagnostic image is absent locally | No `docker run`/`compose run` is attempted | Fails closed with a target-specific message; no image pull, build, migration, runtime activation, or service reconciliation |
| Backend dependency failure | Redis URL/configuration or bounded ping fails | Does not start migration/bootstrap | Redacted, target-specific block message |
| CMS dependency failure | PostgreSQL or MinIO bounded check fails | Does not run Strapi initialization | Redacted, target-specific block message |

</frozen-after-approval>

## Code Map

- `scripts/deploy/application.sh` -- operator CLI validation, strict SSH, immutable-ref admission, and direct read-only preflight dispatch without a deployment bundle.
- `scripts/deploy/application/remote-preflight.sh` -- canonical read-only Application preflight: existing checkout/runtime validation, topology/resource admission, and bounded target diagnostics before explicit success exit.
- `scripts/deploy/application/remote-deploy.sh` -- normal staged deployment, protected-input rendering, target deployment branches, and release mutation boundary; it delegates any direct preflight invocation to the read-only runner.
- `scripts/deploy/application/test-preflight-contract.sh` -- static contract plus hermetic wrapper and remote-runner behavior coverage for preflight ordering, target acceptance, and prohibited paths.
- `docs/deployment/application-vps.md` -- canonical Application deployment operation contract.

## Tasks & Acceptance

**Execution:**

- [x] `scripts/deploy/application.sh`, `scripts/deploy/application/remote-deploy.sh`, and `scripts/deploy/application/remote-preflight.sh` -- accept `--preflight-only` only for Backend, CMS, and Storefront, pass a locally resolved immutable commit directly to the read-only runner, and retain matching actionable error text.
- [x] `scripts/deploy/application/remote-preflight.sh` -- run universal checks, target-aware resource reporting, already-running target diagnostics, and read-only MinIO bucket isolation before its explicit success exit; direct wrapper dispatch occurs before bundle/staging creation and every normal deployment mutation.
- [x] `scripts/deploy/application/test-preflight-contract.sh` -- cover supported/blocked CLI targets, immutable-ref admission, resource ordering, Backend Redis, CMS PostgreSQL/MinIO, image/container availability checks, fail-closed routing/redirect/resource cases, and absence/order of every mutation path.
- [x] `docs/deployment/application-vps.md` -- document the three target-only preflight commands and their read-only/fail-closed scope without duplicating implementation detail.

**Acceptance Criteria:**

- Given each supported scoped target, when invoked with `--preflight-only`, then both deployers accept it and the remote flow exits successfully only after its universal and target-specific diagnostics pass.
- Given `full --preflight-only`, when validated locally or remotely, then it is rejected with no deployment action.
- Given an accepted preflight, when its flow is inspected, then runtime installation, image build, migration, bootstrap, seed, service/Nginx reconciliation, health check, and successful-release recording are all after the exit guard.
- Given insufficient disk or memory, when any target preflight runs, then it fails before all deployment mutations and without cleanup/destructive recovery.
- Given a required diagnostic image is absent, when preflight-only runs, then it fails closed without an implicit image pull, build, migration, runtime activation, or service reconciliation.
- Given Backend preflight, when its protected runtime is checked, then authenticated private Redis ping and Medusa Redis/Event/Workflow/Locking configuration are validated with a bound and no migration image build.
- Given CMS preflight, when its protected runtime is checked, then bounded read-only private PostgreSQL and MinIO access diagnostics run without Strapi migration, initialization, or Admin mutation.
- Given Storefront preflight, when it runs, then its behavior remains compatible and emits the shared target/resource reporting format.

## Spec Change Log

## Design Notes

Preflight dispatch occurs before deployment-bundle creation or remote staging. The dedicated runner reads only the existing protected runtime and checkout, verifies that checkout `HEAD` equals the immutable locally resolved commit, then performs topology/resource admission and bounded target diagnostics before its explicit success exit. MinIO bucket isolation uses signed read-only requests against the already validated private endpoint without creating a diagnostic container. Diagnostics use only existing runtime values and explicit timeouts; output names the target but never prints URLs containing credentials or secret values.

## Verification

**Commands:**

- `bash scripts/deploy/application/test-preflight-contract.sh` -- expected: all updated contract assertions pass.
- `bash -n scripts/deploy/application.sh` -- expected: shell syntax passes.
- `bash -n scripts/deploy/application/remote-deploy.sh` -- expected: shell syntax passes.
- `bash -n scripts/deploy/application/remote-preflight.sh` -- expected: shell syntax passes.
- `git diff --check` -- expected: no whitespace errors.

## Suggested Review Order

**Preflight admission and isolation**

- Validates the exact supported targets before SSH or remote deployment work.
  [`application.sh:8`](../../scripts/deploy/application.sh#L8)

- Dispatches the immutable ref directly to the dedicated read-only runner before bundle/staging creation.
  [`application.sh:41`](../../scripts/deploy/application.sh#L41)

- Requires the already-present pinned MinIO diagnostic image before read-only bucket validation.
  [`remote-preflight.sh:26`](../../scripts/deploy/application/remote-preflight.sh#L26)

**Target diagnostics and resource boundary**

- Reports MemAvailable, disk, and Docker usage before target-specific admission.
  [`remote-preflight.sh:138`](../../scripts/deploy/application/remote-preflight.sh#L138)

- Uses only the matching already-running Application container with existing protected runtime credentials.
  [`remote-preflight.sh:154`](../../scripts/deploy/application/remote-preflight.sh#L154)

- Exits before protected runtime installation and every deployment mutation path.
  [`remote-preflight.sh:257`](../../scripts/deploy/application/remote-preflight.sh#L257)

**Contract and operations documentation**

- Asserts target acceptance, no-pull diagnostics, resource ordering, and mutation ordering.
  [`test-preflight-contract.sh:15`](../../scripts/deploy/application/test-preflight-contract.sh#L15)

- Documents commands, target checks, and explicit no-pull failure conditions.
  [`application-vps.md:42`](../../docs/deployment/application-vps.md#L42)
