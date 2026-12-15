# Docker and deployment tooling

`docker/` is Docker definition/build context only. It contains Nginx configuration, Infrastructure Compose and its container-owned reconciliation assets, and the backend migration-debug image assets. It contains no operator deployment or cleanup entry point.

`scripts/deploy/` is the single deployment system. Local/operator launchers are `application.sh`, `infrastructure.sh`, and `run-backend-seed.sh`; `application/remote/` is staged/deployer-controlled code that runs only on the Application VPS; `application/maintenance/` contains explicit Application-VPS maintenance; `shared/` contains the literal dotenv reader used by both deployers. Protected runtime files never enter Git.

```txt
docker/
  infrastructure/                 # Infrastructure Compose + container assets
  nginx/                          # Application edge configuration
  scripts/                        # Dockerfile-owned migration-debug assets only
scripts/deploy/
  application.sh                  # operator: canonical Application deploy
  infrastructure.sh               # operator: canonical Infrastructure deploy
  run-backend-seed.sh             # operator: registered production seeds
  application/{remote,maintenance,tests}/
  infrastructure/
  shared/
```

Application normal startup contains only `nginx`, `storefront`, `backend`, and `cms`; profile-gated `backend-migration` is a one-off utility. PostgreSQL, Redis, and MinIO are remote Infrastructure dependencies. `scripts/deploy/application.sh` is the only normal Application production deployment entry point: `full`/`backend` run Medusa migration/bootstrap, while `cms`/`storefront` remain scoped rollouts.

## Registered production Backend seeds

Run a registered seed from the operator workstation with `./scripts/deploy/run-backend-seed.sh <name>`; this remains apply mode. `./scripts/deploy/run-backend-seed.sh --dry-run <name>` is the legacy local target rendering mode: it never uses SSH or Docker. Category reconciliation alone also supports the remote read-only preview `./scripts/deploy/run-backend-seed.sh categories --dry-run`; it runs only the compiled category seed with `CATEGORY_RECONCILIATION_DRY_RUN=true` and a 10-minute bound. The active `backend-migration` image must contain the reconciler commit and literal dry-run marker; a stale image blocks before preview execution, with no automatic image build or deployment. `locations --dry-run` and all other argument orders/options are blocked. The runner shares the deployment lock, protected Application runtime, strict SSH path, current Compose `backend-migration` image/tag, and a sequential one-off container. It never builds or pulls an image. Registered names are `categories` (`./src/scripts/seeds/product-category-seed.js`) and `locations` (`./src/modules/location/seed.js`). Production runs compiled `.js` artifacts from `/workspace/apps/backend/.medusa/server`; development scripts may use source `.ts` files. Bootstrap seeds live outside `src/migration-scripts`; `pnpm migration` runs schema/link work and then true release-specific data migration scripts, failing closed if either phase fails.

Before registering another seed, verify it is idempotent and non-destructive, ensure the build emits its compiled `.js` artifact, add its explicit allow-list mapping, test dry-run/unknown-name/artifact preflight, commit it, and let the normal image lifecycle build the new artifact. If the current image lacks it, the runner must fail; it must not rebuild automatically.

## Images and configuration

All Docker builds use the repository root context and Node 22.14.0/pnpm 10.11.1. Build public storefront variables are `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` and `APP_PUBLIC_URL`; Compose supplies them. The Dockerfile's placeholder allows structural standalone-image validation only and must never be deployed. Server-only URLs and all credentials remain runtime environment values. The application Compose network is a local bridge, not `internal: true`, because application containers must reach the infrastructure VPS.

For a registry deployment, set `BACKEND_IMAGE`, `STOREFRONT_IMAGE`, `CMS_IMAGE`, and `IMAGE_TAG` to immutable registry paths/tags, then use `deploy.sh --pull --tag <tag>`. Defaults retain the requested local image names. The current Jibimo provider implements mock mode only; do not set another mode until a real provider is implemented and reviewed.

Use the [Application VPS cleanup command](application-vps.md#reusable-deployment) from the workstation. The underlying `scripts/deploy/application/maintenance/cleanup.sh` defaults to preview. Its `--image-retention` mode previews images only, and `--image-retention --apply` removes exact, proven-unreferenced image IDs. It reads per-service current/previous records for backend, backend-migration, CMS, and Storefront, so a targeted rollout can retain distinct service releases. It fails closed if any service lacks both proven releases or either retained image. `--image-history` is a separate dry-run historical retention mode: it retains every image referenced by any running or stopped container and the newest unreferenced `source-*` creation generation per application image family, then removes only older exact image IDs with `--apply`. It protects any shared image ID with a non-target alias and never breaks creation-time ties. `--aggressive`, broad Docker prune, volume/network prune, dangling-image cleanup, and BuildKit cache removal are forbidden.

The `migration-debug` profile is diagnostic-only. Its immutable image checksum-patches the pinned Medusa 2.16.0 compiled files and fails on checksum, anchor, or trace-marker drift. A dependency-free preload exposes optional tracing at `globalThis[Symbol.for("pawsland.medusa.migration.trace.runtime")]`; patched vendor code imports no tracer and retains its upstream behavior when the preload is absent. Trace metadata is restricted to phase, safe module/resolver/link identifiers, counts, concurrency, error type, and active-handle type/count.

Before one authorized run, require passing tracer/patcher/parser/secret fixtures, the debug-target build, Compose rendering, the image smoke fixture, CLI help/version, database-idle checks, and existing backup checksums. The construction trace covers module loading, event bus, custom-link collection/evaluation, link imports/initialization, schema/entity-map/RemoteQuery creation, `MedusaApp` return, all migration entrypoints, resolution/lock-connection/concurrency setup, and each module's option/transaction/advisory-lock/`migrateUp` boundary. Async phases emit begin/end/error plus unref'd 30-second heartbeats.

Run only a named, detached, non-interactive container with no ports, no automatic dependencies, concurrency `1`, a 30-minute outer timeout, protected logs, and no retry. Preserve the container, Docker logs/events, trace JSONL, exit/OOM state, and PostgreSQL evidence. During a confirmed stall, send `SIGUSR2` to capture constructor/count-only active handles; this does not close them. After 15 minutes without a new boundary, perform the two required process/database inspections before graceful stop. Never run the normal migration as part of this diagnosis.

See [application VPS](application-vps.md), [infrastructure VPS](infrastructure-vps.md), and [Nginx](nginx.md).
