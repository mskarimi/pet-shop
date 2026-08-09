# Docker deployment

Application-VPS deployment uses `compose.production.yml`; normal startup contains only `nginx`, `storefront`, `backend`, and `cms`. The profile-gated `backend-migration` one-off service is excluded from normal startup. PostgreSQL, MinIO, and the authenticated private Medusa Redis instance are remote Infrastructure VPS dependencies; Redis is never an Application VPS service.

## Commands

Copy `.env.production.example` to ignored `.env.production`, set real values, then run from any directory. Single-quote a value containing `$` so Compose does not interpolate part of a secret:

```sh
./docker/scripts/build-all.sh [tag]
./docker/scripts/up.sh
./docker/scripts/deploy.sh --build --migrate --tag 2026-07-29
./docker/scripts/status.sh
./docker/scripts/logs.sh backend
```

`up.sh` and `deploy.sh` render Compose and verify both databases plus both MinIO buckets before starting applications. Migrations are never automatic. After protected PostgreSQL backups succeed, run the canonical `pnpm migration` script through the profile-gated migration service once. The automated invocation must use `docker compose run --rm --no-deps -T backend-migration pnpm migration < /dev/null`, wrapped by a 30-minute `timeout --signal=TERM --kill-after=30s`; it must not retry automatically after a timeout. Run it in a durable server-side session with a `0600` log under `/opt/pet-shop-application/logs/bootstrap/`. The pinned migration image publishes no ports, is excluded from normal startup, and runs before Backend startup. Never run sample seeds. `migrate-backend.sh` and `migrate-cms.sh` remain explicit operational commands.

## Registered production Backend seeds

Run a registered seed from the operator workstation with `./scripts/deploy/run-backend-seed.sh <name>`; use `--dry-run` to render its target without SSH or Docker execution. The runner reuses the protected Application runtime, strict SSH path, current Compose `backend-migration` image/tag, and a sequential one-off container. It never builds or pulls an image. Registered names are `categories` (`./src/migration-scripts/product-category-seed.js`) and `locations` (`./src/modules/location/seed.js`). Production runs compiled `.js` artifacts from `/workspace/apps/backend/.medusa/server`; development scripts may use source `.ts` files.

Before registering another seed, verify it is idempotent and non-destructive, ensure the build emits its compiled `.js` artifact, add its explicit allow-list mapping, test dry-run/unknown-name/artifact preflight, commit it, and let the normal image lifecycle build the new artifact. If the current image lacks it, the runner must fail; it must not rebuild automatically.

## Images and configuration

All Docker builds use the repository root context and Node 22.14.0/pnpm 10.11.1. Build public storefront variables are `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` and `APP_PUBLIC_URL`; Compose supplies them. The Dockerfile's placeholder allows structural standalone-image validation only and must never be deployed. Server-only URLs and all credentials remain runtime environment values. The application Compose network is a local bridge, not `internal: true`, because application containers must reach the infrastructure VPS.

For a registry deployment, set `BACKEND_IMAGE`, `STOREFRONT_IMAGE`, `CMS_IMAGE`, and `IMAGE_TAG` to immutable registry paths/tags, then use `deploy.sh --pull --tag <tag>`. Defaults retain the requested local image names. The current Jibimo provider implements mock mode only; do not set another mode until a real provider is implemented and reviewed.

`clean.sh` only removes stopped containers from this Compose project. `--aggressive` also prunes images labelled `com.petshop.managed=true`; it never touches remote data, certificates, volumes, build cache, or unrelated images.

The `migration-debug` profile is diagnostic-only. Its immutable image checksum-patches the pinned Medusa 2.16.0 compiled files and fails on checksum, anchor, or trace-marker drift. A dependency-free preload exposes optional tracing at `globalThis[Symbol.for("pawsland.medusa.migration.trace.runtime")]`; patched vendor code imports no tracer and retains its upstream behavior when the preload is absent. Trace metadata is restricted to phase, safe module/resolver/link identifiers, counts, concurrency, error type, and active-handle type/count.

Before one authorized run, require passing tracer/patcher/parser/secret fixtures, the debug-target build, Compose rendering, the image smoke fixture, CLI help/version, database-idle checks, and existing backup checksums. The construction trace covers module loading, event bus, custom-link collection/evaluation, link imports/initialization, schema/entity-map/RemoteQuery creation, `MedusaApp` return, all migration entrypoints, resolution/lock-connection/concurrency setup, and each module's option/transaction/advisory-lock/`migrateUp` boundary. Async phases emit begin/end/error plus unref'd 30-second heartbeats.

Run only a named, detached, non-interactive container with no ports, no automatic dependencies, concurrency `1`, a 30-minute outer timeout, protected logs, and no retry. Preserve the container, Docker logs/events, trace JSONL, exit/OOM state, and PostgreSQL evidence. During a confirmed stall, send `SIGUSR2` to capture constructor/count-only active handles; this does not close them. After 15 minutes without a new boundary, perform the two required process/database inspections before graceful stop. Never run the normal migration as part of this diagnosis.

See [application VPS](application-vps.md), [infrastructure VPS](infrastructure-vps.md), and [Nginx](nginx.md).
