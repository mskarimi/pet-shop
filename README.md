# Pet Shop

Pet Shop is a pnpm 10 monorepo with a Medusa backend, Next.js storefront, and Strapi CMS. This README is the practical starting point for local development and safe production operations.

## Project structure

```txt
apps/
  backend/       # Medusa commerce API
  storefront/    # Next.js customer storefront
  cms/           # Strapi CMS
docker/          # Docker definitions, build-context assets, Nginx and Infrastructure config
scripts/deploy/  # deployment orchestration, remote helpers, maintenance, validation
docs/            # canonical project and deployment documentation
_bmad/           # BMAD configuration and project rules
```

Install dependencies from the repository root:

```bash
pnpm install
```

Common local commands are `pnpm dev`, `pnpm build`, `pnpm lint`, and `pnpm test`. For application-specific commands, see [AGENTS.md](AGENTS.md).

## Production topology

```txt
Infrastructure VPS                 Application VPS
├── PostgreSQL                      ├── Medusa
├── Redis                           ├── Strapi
└── MinIO                           ├── Next.js Storefront
                                   └── Nginx
```

The Application VPS must never host a PostgreSQL server, Redis server, or MinIO server. `backend-migration`, `minio/mc`, and Certbot are permitted short-lived utilities under the canonical workflows.

## Where deployment scripts are executed

Run every command below from the repository root unless its command block says otherwise.

| Script | Run from | Purpose | Manual use |
| --- | --- | --- | --- |
| `scripts/deploy/application.sh` | **Local/operator machine** | Canonical Application VPS deployment | Yes |
| `scripts/deploy/infrastructure.sh` | **Local/operator machine** | Canonical Infrastructure VPS deployment | Yes |
| `scripts/deploy/run-backend-migration.sh` | **Local/operator machine** | Run Backend migrations without an application deployment | Yes, controlled |
| `scripts/deploy/run-backend-seed.sh` | **Local/operator machine** | Run an allow-listed production backend seed | Yes, controlled |
| `scripts/deploy/application/maintenance/cleanup.sh` | **Application VPS** | Provenance-aware container/image cleanup | Yes, controlled |
| `scripts/deploy/application/maintenance/reconcile-release-state.sh` | **Application VPS** | Rebuild authoritative release provenance from healthy running containers | Yes, controlled recovery |
| `scripts/deploy/application/remote-deploy.sh` | Staged remote implementation | Deployment internals | No |
| `scripts/deploy/application/remote/*.sh` | Application VPS, deployer-controlled | Health, migration, and dependency helpers | No |
| `scripts/deploy/infrastructure/remote-deploy.sh` | Infrastructure VPS, staged by launcher | Infrastructure convergence internals | No |
| `docker/infrastructure/{postgres,minio}/*.sh` | Container entry/reconciliation context | Infrastructure container assets | No |

Do not invoke remote/internal helpers directly. The canonical launchers provide strict SSH, deployment locking, protected runtime staging, private-endpoint/topology checks, resource gates, ordering of migrations/bootstrap, target-aware rollout, and health validation.

There is no supported direct Infrastructure-VPS shell command. Use the local `scripts/deploy/infrastructure.sh` launcher; it stages the required remote implementation itself.

## Protected deployment files

Never commit, copy into the checkout, or print complete production environment files.

| Location | Purpose |
| --- | --- |
| Local/operator: `.env.production` | Protected immutable deployment input for both deployers |
| Application VPS: `/opt/pet-shop-application/runtime/.env.runtime` | Protected Application runtime environment |
| Application VPS: `/opt/pet-shop-application/runtime/successful-release.env` | Protected per-service release/rollback record |
| Infrastructure VPS: `/opt/pet-shop-infrastructure/.env.runtime` | Protected Infrastructure runtime environment |

The local launchers require one root-level PEM and a trusted SSH host key in addition to `.env.production`. They may read the ignored supplemental `.env.pro.backup.db` when present. Runtime staging is performed by the launchers; do not create a local production runtime file.

## Local Backend migration

**Run on: LOCAL DEVELOPMENT MACHINE**, from the repository root:

```bash
./scripts/deploy/run-backend-migration.sh --local
```

The command changes into `apps/backend`, lets Medusa load its normal local environment, and runs the canonical fail-closed migration package command: schema/module work first, then true release-specific data migration scripts. It neither seeds, resets, nor drops data and does not start applications. Re-running it is safe when no migration is pending; a failed phase returns non-zero. No `sudo` is used.

## Production Backend migration

**Run on: LOCAL / OPERATOR MACHINE**, from the repository root:

```bash
# Non-mutating gate: strict SSH, runtime, lock, image, Backend health, and private PostgreSQL reachability
./scripts/deploy/run-backend-migration.sh --production --preflight-only

# Execute one migration only after the preflight succeeds
./scripts/deploy/run-backend-migration.sh --production
```

The operator machine needs the protected root `.env.production`, exactly one root PEM, and a verified Application VPS SSH host key. The launcher uses `sudo -n` only on the Application VPS, reads its protected `/opt/pet-shop-application/runtime/.env.runtime`, resolves the current `BACKEND_MIGRATION_IMAGE_TAG` through Compose, verifies that it matches the running Backend image tag, takes the shared deployment lock, and runs the existing `backend-migration` container with the canonical command. It never builds or pulls an image; deploys/restarts Backend, Storefront, CMS, or Nginx; runs bootstrap/seeds; or changes Infrastructure services. A failed preflight or migration stops immediately and is never retried automatically; inspect the protected remote migration output before deciding on a follow-up.

## Application deployment

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/application.sh full
./scripts/deploy/application.sh backend
./scripts/deploy/application.sh cms
./scripts/deploy/application.sh storefront
```

| Target | What it does |
| --- | --- |
| `full` | Safety preflight; backend migration/bootstrap; backend, CMS, Storefront, and Nginx reconciliation; final validation. |
| `backend` | Safety preflight; required Medusa migration/bootstrap; Backend rollout only. |
| `cms` | Safety preflight and CMS migration/initialization; CMS rollout only. No Medusa migration/bootstrap. |
| `storefront` | Safety preflight and Storefront build/reconciliation only. **No Medusa migration, bootstrap, Backend rollout, or CMS rollout.** |

The `pnpm deploy:application` alias runs the default `full` target. Prefer the shell command when selecting a specific target.

### Storefront preflight

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/application.sh storefront --preflight-only
```

This validates the deployment lock, protected runtime inputs, Application/Infrastructure topology and private reachability, bounded MinIO access, and resource gate. It does not activate runtime state, build, reconcile, or deploy Storefront.

## Infrastructure deployment

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/infrastructure.sh
# Equivalent convenience alias:
pnpm deploy:infrastructure
```

This is the only supported way to converge the private Infrastructure VPS. It preserves existing data and configures only PostgreSQL, Redis, and MinIO; it does not deploy the application repository, application services, or Nginx.

## Registered production backend seeds

**Run on: LOCAL / OPERATOR MACHINE**

```bash
# Render the target without SSH or Docker execution
./scripts/deploy/run-backend-seed.sh --dry-run categories

# Execute an approved idempotent seed
./scripts/deploy/run-backend-seed.sh categories
./scripts/deploy/run-backend-seed.sh locations
```

Only `categories` and `locations` are accepted. The runner uses the current Application `backend-migration` image, shares the deployment lock, and never builds or pulls an image.

## Docker image cleanup

**Run on: APPLICATION VPS**. Change into the managed repository checkout first:

```bash
cd /opt/pet-shop-application/repository

# Preview exact candidates; does not delete images
sudo env PETSHOP_RUNTIME_ENV_FILE=/opt/pet-shop-application/runtime/.env.runtime \
  ./scripts/deploy/application/maintenance/cleanup.sh --image-retention

# Apply only after reviewing the preview
sudo env PETSHOP_RUNTIME_ENV_FILE=/opt/pet-shop-application/runtime/.env.runtime \
  ./scripts/deploy/application/maintenance/cleanup.sh --image-retention --apply
```

Cleanup retains each service family’s current release, one immediately previous valid rollback release, all images referenced by containers, and required utility images. Release tracking is target-aware: Backend, backend-migration, CMS, and Storefront can legitimately have different current tags. It fails closed when provenance is incomplete.

Never use `docker system prune -a`, `docker image prune -a`, `docker volume prune`, or `docker network prune` for production maintenance.

### Repairing release provenance

Use this only when cleanup reports incomplete/stale release provenance after a recovery or previously interrupted deployment. It validates the healthy running Backend, CMS, and Storefront containers and their exact local image IDs, then atomically rebuilds `successful-release.env`; it does not build images, run migrations, replace containers, or use staged runtime image tags as evidence. When a prior rollback cannot be proven, it records `ROLLBACK_STATE=uncertain`, and cleanup conservatively keeps historical images.

**Run on: APPLICATION VPS**

```bash
cd /opt/pet-shop-application/repository

sudo env PETSHOP_RUNTIME_ENV_FILE=/opt/pet-shop-application/runtime/.env.runtime \
  ./scripts/deploy/application/maintenance/reconcile-release-state.sh
```

## Common deployment workflows

### Storefront-only change

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/application.sh storefront --preflight-only
./scripts/deploy/application.sh storefront
```

### Backend-only change

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/application.sh backend
```

### CMS-only change

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/application.sh cms
```

### Full application deployment

**Run on: LOCAL / OPERATOR MACHINE**

```bash
./scripts/deploy/application.sh full
```

## Production safety

- Do not replace the canonical deployer with manual `docker compose up` commands.
- Do not run `full` for a Storefront-only change.
- Do not manually run Medusa migration/bootstrap for a Storefront deployment.
- Do not run internal remote helpers or container-owned Infrastructure scripts manually.
- Do not copy protected runtime files into Git or log their contents.
- UFW is externally managed; project tooling only inspects it and never changes it.

## Further documentation

- [Deployment policy](docs/deployment/policy.md)
- [Application VPS](docs/deployment/application-vps.md)
- [Infrastructure VPS](docs/deployment/infrastructure-vps.md)
- [Docker and deployment tooling](docs/deployment/docker.md)
- [Environment inventory](docs/deployment/environment-inventory.md)
- [Troubleshooting](docs/deployment/troubleshooting.md)
