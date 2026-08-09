---
title: 'Provision reusable private PostgreSQL 18 and MinIO infrastructure VPS'
type: 'chore'
created: '2026-08-08'
status: 'in-progress'
review_loop_iteration: 0
baseline_commit: 'e9f38515a8f1a10cda448f4159e2daa15a6a759c'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/_bmad/custom/project-rule-enforcement.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-docker-two-vps-production-deployment.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The existing infrastructure Compose definition is incomplete and unsuitable for repeatable provisioning of the new database server: it includes Redis, lacks the referenced PostgreSQL access-control file, uses non-Quay MinIO images, and relies on first-boot-only database creation.

**Approach:** Convert the existing infrastructure assets into a single, idempotent SSH deployment command that installs nothing unnecessarily, runs PostgreSQL 18 and Quay MinIO with durable volumes, reconciles application databases/buckets over the private network, and safely converges UFW rules without touching local `.env.*` inputs.

## Boundaries & Constraints

**Always:** Read immutable local production inputs only; discover the sole root PEM and enforce mode 0600; use strict SSH host-key verification; deploy only infrastructure runtime files to a predictable remote directory; bind PostgreSQL and MinIO API to the infrastructure private IP; keep the MinIO Console loopback-only; use `postgres:18`, `quay.io/minio/minio`, and `quay.io/minio/mc`; preserve existing data/containers/volumes/buckets; use the database names in the existing Medusa and Strapi URLs; create separate least-privilege database and MinIO users; permit only the Application VPS private IP for ports 5432/9000; retain the established intentional anonymous download policy only for the two fixed media buckets.

**Ask First:** Missing production values, a host-key mismatch or absent trusted host key, a mismatched private interface, an incompatible existing PostgreSQL/MinIO state, failed private-network reachability, or any change that would delete/recreate data, bucket, role, database, container, volume, firewall baseline, application, Nginx, or Redis.

**Never:** Modify/delete/rename local `.env.*` files or PEM content; disclose secrets; install/pull/configure/start Redis; publish infrastructure ports publicly; use `StrictHostKeyChecking=no`; clone application source to the infrastructure host; use a one-shot-only initialization mechanism; reset firewall rules; execute destructive Docker/database/bucket operations.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Fresh VPS | Required immutable values and trusted SSH key are valid | Docker services, private bindings, persistent volumes, databases/users, buckets/policies, and firewall rules converge | Validate health and ownership before success |
| Repeat deployment | Services/data/rules already exist | Reconcile missing or drifted grants/configuration; preserve all data | No drop, volume removal, or bucket recreation |
| Missing bootstrap input | Required value is absent or empty | Report its exact variable name without exposing values | Stop before copying runtime secrets or changing host state |
| Unsafe host/network state | Host key/private IP/firewall precondition fails | Preserve current server configuration | Stop the affected deployment step with a redacted reason |

</frozen-after-approval>

## Active Implementation Constraints

- Affected applications: no application code changes; backend/CMS configuration and deployment contracts are inspected as consumers only.
- Instructions reviewed: `AGENTS.md`, `apps/backend/AGENTS.md`, `apps/cms/AGENTS.md`, and project rule enforcement; infrastructure changes must preserve Medusa/Strapi DB and MinIO contracts.
- Documentation/pattern evidence: current `docker/infrastructure/compose.yml`, its MinIO initializer, `docs/deployment/infrastructure-vps.md`, application remote-service verification, and the prior two-VPS/MinIO specs.
- Implementation constraints: separate remote runtime env (0600), only infrastructure inputs transferred, no application repository transfer, one authenticated persistent Infrastructure Redis service for Medusa only, explicit private host bindings, and no UFW mutation.
- Validation: rendered Compose, shell syntax, immutable-input checksum, live strict-SSH preflight, Docker/service/volume/role/bucket/firewall/listener inspection, and `git diff --check`.

## Code Map

- `docker/infrastructure/compose.yml` — private PostgreSQL 18/MinIO service definitions and durable named volumes.
- `docker/infrastructure/postgres/*` — private HBA configuration and repeatable role/database reconciliation.
- `docker/infrastructure/minio/initialize.sh` — repeatable Quay `mc` bucket, user, and least-privilege policy setup.
- `scripts/deploy/infrastructure.sh` and `scripts/deploy/infrastructure/*` — local validation, secure transfer, remote convergence, health, and exposure checks.
- `package.json` — one-command infrastructure deployment entry point.
- `docker/infrastructure/.env.production.example`, `docs/deployment/infrastructure-vps.md` — nonsecret contract and concise operator guidance.

## Tasks & Acceptance

**Execution:**
- [ ] Update infrastructure Compose/configuration to remove Redis, use the mandated images, bind only private/loopback endpoints, add health checks, and retain PostgreSQL/MinIO named volumes.
- [ ] Add idempotent PostgreSQL reconciliation that reads the configured URL database names, creates or validates separate application roles/databases/grants without dropping data, and applies an Application-VPS-only HBA rule.
- [ ] Harden repeatable `mc` provisioning for the two configured buckets, separate credentials, scoped policies, and existing public-read-only media policy; preserve existing buckets/data.
- [ ] Add a secure reusable SSH deployer: redacted required-variable checks, PEM discovery/mode, strict trusted-host check, Docker/host/network preflight, restricted runtime-env transfer, private-IP validation, safe UFW convergence, service deployment, and live validation.
- [ ] Add the package command and compact infrastructure operator documentation/template variables; document private authenticated Redis for Medusa and its Application-VPS-only remote runtime contract.

**Acceptance Criteria:**
- Given valid infrastructure inputs and a trusted target, when the deployment command runs, then it converges PostgreSQL 18 and Quay MinIO without deploying Redis or application services.
- Given an already-provisioned target, when the command runs again, then databases, roles, buckets, volumes, and data remain intact while validation still succeeds.
- Given the expected private addresses, when listeners and firewall rules are inspected, then only the Application VPS can reach PostgreSQL/MinIO API, Console remains loopback-only, and no public infrastructure binding exists.
- Given the two configured databases and buckets, when authenticated checks run, then both application identities access only their intended database/bucket and all secrets remain redacted.

## Spec Change Log

## Design Notes

The Application-VPS Compose and existing `check-infrastructure.sh` still require an external Redis URL, but this user-authorized scope explicitly forbids Redis on the new infrastructure VPS. They remain untouched; later Application-VPS work must reconcile that product/runtime dependency separately rather than silently reintroducing Redis here.

The immutable inputs provide all PostgreSQL, private-network, application MinIO credential, and bucket values. `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` are absent, so live provisioning cannot begin until they are supplied through an immutable input file.

## Verification

**Commands:**
- `pnpm deploy:infrastructure` — expected: preflight, private infrastructure convergence, and redacted validation succeed.
- `docker compose --env-file <redacted-runtime-env> -f docker/infrastructure/compose.yml config --quiet` — expected: configuration renders without Redis.
- `git diff --check` — expected: no whitespace errors.

**Manual checks (if Application VPS is not deployed):**
- Inspect host bindings, `pg_hba.conf`, UFW, health probes, durable volumes, database role/database ownership, and `mc` bucket/policy output; report expected private endpoints without credentials.
