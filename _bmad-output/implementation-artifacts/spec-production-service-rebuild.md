---
title: 'Safe production single-service rebuild'
type: 'chore'
created: '2026-08-06'
status: 'done'
baseline_commit: '01e55c53ec54f01a9d8438ed39d47a0704968c1a'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/deployment/docker.md'
  - '{project-root}/docs/deployment/application-vps.md'
  - '{project-root}/docs/deployment/nginx.md'
  - '{project-root}/compose.production.yml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Operators need a predictable, single-service production rebuild path that can recover from a failed replacement without affecting stateful infrastructure or unrelated application services.

**Approach:** Add `docker/deployment/rebuild-app.sh`, a strict-Bash operational script for `backend`, `cms`, `storefront`, or `nginx`. It will derive image/container state from the rendered Compose configuration, serialize per-service runs, validate and build only the selected service, wait for health, and perform scoped image/container rollback and cleanup.

## Boundaries & Constraints

**Always:** Default to `REPO_DIR=/opt/pet-shop-application/repository`, `ENV_FILE=/opt/pet-shop-application/.env.runtime`, `COMPOSE_FILE=compose.production.yml`, and `HEALTH_TIMEOUT=180`, while accepting environment overrides. Require Docker/Compose, the repository/env/Compose files, rendered Compose validity, an allowed configured service, and an exclusive `/tmp/pawsland-rebuild-<service>.lock`. Use `docker compose --env-file ... -f ...` exclusively with `build --pull=false`, `up -d --no-deps --force-recreate`, no-cache only by explicit flag, and `set -Eeuo pipefail`. Preserve 80/443 for Nginx and validate its config before accepting a rollout. Give CMS an extended effective timeout. Keep all environment contents and secrets out of output.

**Ask First:** Do not broaden the script to database/infrastructure services, add automatic migrations or seeds, alter Compose/image release configuration, or add a public health endpoint if the current storefront configuration cannot be probed safely.

**Never:** Run Compose down, destructive Docker prune commands, migrations, seeds, or remove volumes, networks, BuildKit cache, protected environment files, images used by containers, or other services. Do not run a real production rebuild while implementing or validating the script.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|---------------------------|----------------|
| Normal rollout | Allowed service and a healthy existing container/image | Build and force-recreate only that service, confirm new container readiness, then scoped cleanup and status | Exit zero only after all health checks pass |
| Build failure | `docker compose build` fails | Current container remains untouched; temporary rollback tag is removed | Exit nonzero |
| Unhealthy replacement | New container exits, becomes dead/restarts, or misses deadline | Show last 120 service logs, remove only failed replacement, restore old image tag and recreate old version, verify rollback | Exit nonzero; preserve both images on rollback failure and issue a critical error |
| Invalid/concurrent invocation | Unsupported flag/service, absent prerequisites, invalid Compose, existing service lock | Do no Docker mutation | Explain the non-secret reason and exit nonzero |
| Shared old/failed image | Candidate cleanup image is referenced by another container | Keep the image | Report why image cleanup is skipped |

</frozen-after-approval>

## Code Map

- `compose.production.yml` -- canonical Compose file: `backend`, `storefront`, `cms`, and `nginx`; build/image declarations, health checks, and Nginx port mappings.
- `docker/scripts/common.sh` -- existing strict-mode Compose wrapper and production operational naming conventions; script must intentionally use the new runtime-file defaults supplied by the request.
- `docker/scripts/health-check.sh` -- established container and public/storefront health probe patterns.
- `docs/deployment/{docker,application-vps,nginx}.md` -- deployment constraints: no automatic migrations, only Nginx public ports, and pre-rollout `nginx -t`.

## Tasks & Acceptance

**Execution:**

- [x] `docker/deployment/rebuild-app.sh` -- add a `755`, documented Bash entrypoint parsing exactly one allowed service and optional `--no-cache`; validate prerequisites/config/service/lock before mutating Docker state.
- [x] `docker/deployment/rebuild-app.sh` -- record original container/image identifiers, apply an unguessable per-run temporary rollback tag, build/recreate only the target, and poll Docker inspection data until the replacement is continuously running and healthy when a healthcheck exists.
- [x] `docker/deployment/rebuild-app.sh` -- implement service-aware probes: an extended CMS wait window, safe public storefront `/healthz` probing when curl/wget is available, and an Nginx config test before acceptance without changing its 80/443 mappings.
- [x] `docker/deployment/rebuild-app.sh` -- add failure traps/paths that distinguish pre-rollout/build failure from unhealthy rollout; perform the specified rollback, confirm its health, and conditionally clean only unreferenced images/tags/containers.
- [x] `docker/deployment/rebuild-app.sh` -- print final selected-service status, never reveal env values, and avoid prohibited Docker/Compose/database operations.

**Acceptance Criteria:**

- Given a valid invocation for any of `backend`, `cms`, `storefront`, or `nginx`, when a rebuild succeeds, then only that Compose service is built and force-recreated, its health is verified before success, and final status is printed.
- Given `--no-cache`, when building, then and only then the selected Compose build receives `--no-cache`; all builds use `--pull=false`.
- Given a build error, when no replacement has started, then the original container is not recreated or removed, the temporary tag alone is removed, and the script exits nonzero.
- Given an unhealthy replacement, when timeout or a failed container state occurs, then its 120-line log tail is displayed, only the failed replacement is removed, old image configuration is restored and recreated, rollback health is verified, and the script exits nonzero.
- Given a failed rollback, when old-version health cannot be restored, then neither relevant image is deleted and the output identifies the condition as critical.
- Given a shared image, when cleanup runs, then that image remains untouched; no volumes, networks, BuildKit cache, database/infrastructure service, migration, seed, or protected env file is touched.

## Design Notes

The script should use a single Compose argument array and read state with `docker inspect`, not compose output formatting. It must capture the current image reference from the running container and the replacement reference from the rendered service configuration, so it does not invent tags or IDs. A trap should release the lock and remove only a leftover temporary rollback tag; it must not automatically delete a new image after a rollback error.

For rollback, the script should retag the old image to the configured service image reference before `up -d --no-deps --force-recreate`. This restores the exact local image that Compose selects without editing env files. Before deleting any old or failed image, enumerate all container references (including stopped containers); delete only on a true zero-use result.

## Verification

**Commands:**

- `bash -n docker/deployment/rebuild-app.sh` -- expected: Bash syntax succeeds.
- `shellcheck docker/deployment/rebuild-app.sh` -- expected: no findings, only if ShellCheck is already installed.
- `git diff --check` -- expected: no whitespace errors.
- `stat -f '%Lp %N' docker/deployment/rebuild-app.sh` -- expected: mode is `755`.

**Manual checks (if no CLI):**

- Inspect the script for no `docker compose down`, prune, migration, seed, volume, network, or secret-printing operations; do not execute a real rebuild.

## Suggested Review Order

**Operational entry point**

- Establishes strict inputs, Compose validation, and the exclusive service lock.
  [`rebuild-app.sh:1`](../../docker/deployment/rebuild-app.sh#L1)

**Rollback preservation**

- Captures original state, tags rollback image, and deletes images only after fail-closed usage checks.
  [`rebuild-app.sh:92`](../../docker/deployment/rebuild-app.sh#L92)

- Restores the old image and verifies recovery after a failed replacement.
  [`rebuild-app.sh:183`](../../docker/deployment/rebuild-app.sh#L183)

**Rollout verification**

- Enforces running, healthy, restart-free stability plus service-specific probes.
  [`rebuild-app.sh:148`](../../docker/deployment/rebuild-app.sh#L148)

- Limits rebuild/recreate operations to the selected service and presents final status.
  [`rebuild-app.sh:237`](../../docker/deployment/rebuild-app.sh#L237)
