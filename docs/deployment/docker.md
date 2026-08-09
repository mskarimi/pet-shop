# Docker deployment

Application-VPS deployment uses `compose.production.yml`; normal startup contains only `nginx`, `storefront`, `backend`, and `cms`. The profile-gated `backend-migration` one-off service is excluded from normal startup. PostgreSQL, MinIO, and the authenticated private Medusa Redis instance are remote Infrastructure VPS dependencies; Redis is never an Application VPS service.

## Scope

`scripts/deploy/application.sh` is the only normal Application production deployment entry point. It stages the protected runtime, takes the shared deployment lock, validates the private two-VPS contract, and runs the bounded authenticated MinIO preflight for every target. Medusa migration/bootstrap is limited to `full` and `backend`; `storefront` and `cms` remain scoped service rollouts. Do not use the scripts below as an alternate production deployment path.

The following Compose helpers are local structural diagnostics only; they do not authorize provisioning, migration, seed, or production rollout:

```sh
./docker/scripts/build-all.sh [tag]
./docker/scripts/up.sh
./docker/scripts/deploy.sh --build --migrate --tag 2026-07-29
./docker/scripts/status.sh
./docker/scripts/logs.sh backend
```

The profile-gated migration image publishes no ports and is excluded from normal startup. The canonical deployer alone runs migrations before Backend rollout; never run sample/demo/full-data seeds. `migrate-backend.sh` and `migrate-cms.sh` remain deployer-controlled operational commands, not image-build/start behavior.

## Registered production Backend seeds

Run a registered seed from the operator workstation with `./scripts/deploy/run-backend-seed.sh <name>`; use `--dry-run` to render its target without SSH or Docker execution. The runner shares the deployment lock, protected Application runtime, strict SSH path, current Compose `backend-migration` image/tag, and a sequential one-off container. It never builds or pulls an image. Registered names are `categories` (`./src/migration-scripts/product-category-seed.js`) and `locations` (`./src/modules/location/seed.js`). Production runs compiled `.js` artifacts from `/workspace/apps/backend/.medusa/server`; development scripts may use source `.ts` files.

Before registering another seed, verify it is idempotent and non-destructive, ensure the build emits its compiled `.js` artifact, add its explicit allow-list mapping, test dry-run/unknown-name/artifact preflight, commit it, and let the normal image lifecycle build the new artifact. If the current image lacks it, the runner must fail; it must not rebuild automatically.

## Images and configuration

All Docker builds use the repository root context and Node 22.14.0/pnpm 10.11.1. Build public storefront variables are `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` and `APP_PUBLIC_URL`; Compose supplies them. The Dockerfile's placeholder allows structural standalone-image validation only and must never be deployed. Server-only URLs and all credentials remain runtime environment values. The application Compose network is a local bridge, not `internal: true`, because application containers must reach the infrastructure VPS.

For a registry deployment, set `BACKEND_IMAGE`, `STOREFRONT_IMAGE`, `CMS_IMAGE`, and `IMAGE_TAG` to immutable registry paths/tags, then use `deploy.sh --pull --tag <tag>`. Defaults retain the requested local image names. The current Jibimo provider implements mock mode only; do not set another mode until a real provider is implemented and reviewed.

`clean.sh` without arguments only removes stopped containers from this Compose project. Its explicit `--image-retention` mode is the canonical Application image cleanup mechanism: it derives the current tag and configured image repositories from protected runtime, requires the authoritative current/previous success record, and prints exact candidates. `--image-retention --apply` is required to remove each approved image by exact ID. It checks all running and stopped container references first, preserves the current and rollback release across backend/backend-migration/CMS/Storefront, and fails closed if provenance is incomplete. It rejects `--aggressive`; label-based image pruning can delete an active or rollback `backend-migration` image. Never use broad Docker/volume/network pruning or remove BuildKit cache through this path.

The `migration-debug` profile is diagnostic-only. Its immutable image checksum-patches the pinned Medusa 2.16.0 compiled files and fails on checksum, anchor, or trace-marker drift. A dependency-free preload exposes optional tracing at `globalThis[Symbol.for("pawsland.medusa.migration.trace.runtime")]`; patched vendor code imports no tracer and retains its upstream behavior when the preload is absent. Trace metadata is restricted to phase, safe module/resolver/link identifiers, counts, concurrency, error type, and active-handle type/count.

Before one authorized run, require passing tracer/patcher/parser/secret fixtures, the debug-target build, Compose rendering, the image smoke fixture, CLI help/version, database-idle checks, and existing backup checksums. The construction trace covers module loading, event bus, custom-link collection/evaluation, link imports/initialization, schema/entity-map/RemoteQuery creation, `MedusaApp` return, all migration entrypoints, resolution/lock-connection/concurrency setup, and each module's option/transaction/advisory-lock/`migrateUp` boundary. Async phases emit begin/end/error plus unref'd 30-second heartbeats.

Run only a named, detached, non-interactive container with no ports, no automatic dependencies, concurrency `1`, a 30-minute outer timeout, protected logs, and no retry. Preserve the container, Docker logs/events, trace JSONL, exit/OOM state, and PostgreSQL evidence. During a confirmed stall, send `SIGUSR2` to capture constructor/count-only active handles; this does not close them. After 15 minutes without a new boundary, perform the two required process/database inspections before graceful stop. Never run the normal migration as part of this diagnosis.

See [application VPS](application-vps.md), [infrastructure VPS](infrastructure-vps.md), and [Nginx](nginx.md).
