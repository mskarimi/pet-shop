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

## Production deployment commands

Run workstation commands from the repository root. Start a separate SSH session to the named VPS for commands marked **Application VPS** or **Infrastructure VPS**.

| Entry point | Where to run it | Purpose |
| --- | --- | --- |
| [application.sh](scripts/deploy/application.sh) | Workstation | Deploy all applications or one of Backend, CMS, and Storefront |
| [infrastructure.sh](scripts/deploy/infrastructure.sh) | Workstation | Converge PostgreSQL, Redis, and MinIO on the separate VPS |
| [run-backend-migration.sh](scripts/deploy/run-backend-migration.sh) | Workstation | Run the canonical Backend migration by itself |
| [run-backend-seed.sh](scripts/deploy/run-backend-seed.sh) | Workstation | Preview or run a registered production seed |
| [clean.sh](scripts/deploy/clean.sh) | Workstation | Preview or apply Application Docker cleanup through the deployer's SSH path |
| [cleanup.sh](scripts/deploy/application/maintenance/cleanup.sh) | Application VPS | Underlying cleanup runner for direct maintenance |
| [reconcile-release-state.sh](scripts/deploy/application/maintenance/reconcile-release-state.sh) | Application VPS | Repair the release record after an interrupted deployment or recovery |
| [install-tls-renewal.sh](scripts/deploy/application/maintenance/install-tls-renewal.sh) | Application VPS, reviewed staging directory | Install the TLS maintenance units and optionally enable the timer |

The launchers invoke `remote-deploy.sh`, `remote-preflight.sh`, and the helpers under `scripts/deploy/application/remote/` themselves. The PostgreSQL and MinIO shell assets under `docker/infrastructure/` run in their container context. Deployment test scripts belong on the workstation or in an isolated test environment.

### Workstation setup

Use the protected root `.env.production`, exactly one root-level PEM, and a verified SSH host key for each VPS. The deployment launchers may also read the ignored `.env.pro.backup.db`. Use a clean checkout of the intended release and verify the source before deployment.

```bash
git status --short --branch
git rev-parse HEAD
git diff --check
```

| Protected file | Owner |
| --- | --- |
| `.env.production` and optional `.env.pro.backup.db` | Operator workstation |
| `/opt/pet-shop-application/runtime/.env.runtime` | Application deployer |
| `/opt/pet-shop-application/runtime/successful-release.env` | Application release record |
| `/opt/pet-shop-infrastructure/.env.runtime` | Infrastructure deployer |

The launchers stage runtime configuration. Keep protected files out of Git and avoid printing the complete file or container environment. Preserve the existing strict SSH host-key verification. See the [environment inventory](docs/deployment/environment-inventory.md) for variable ownership.

### Open a server shell for checks

**Workstation**, in Bash. Choose `APPLICATION` or `INFRASTRUCTURE` to read only that VPS's SSH settings from the protected input.

```bash
vps_role=APPLICATION
operator_env=.env.production
ssh_config() {
  node scripts/deploy/infrastructure/runtime-env.mjs --get "$1" "$operator_env"
}
vps_host="$(ssh_config "${vps_role}_VPS_PUBLIC_HOST")"
vps_user="$(ssh_config "${vps_role}_VPS_SSH_USER")"
vps_port="$(ssh_config "${vps_role}_VPS_SSH_PORT")"
known_hosts="$(ssh_config VERIFIED_KNOWN_HOSTS_FILE 2>/dev/null || true)"
[[ -r "$known_hosts" ]] || known_hosts="$HOME/.ssh/known_hosts"
deploy_pem=(./*.pem)
ssh -i "${deploy_pem[0]}" -p "$vps_port" \
  -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$known_hosts" \
  "$vps_user@$vps_host"
```

### Backend only

**Workstation**

```bash
./scripts/deploy/application.sh backend --preflight-only
./scripts/deploy/application.sh backend
```

Runs Medusa migrations and the narrow publishable-key bootstrap, then builds and updates Backend. It shares the application deployment lock and preserves the existing Infrastructure services, credentials, and Admin accounts.

### CMS only

**Workstation**

```bash
./scripts/deploy/application.sh cms --preflight-only
./scripts/deploy/application.sh cms
```

Builds Strapi, runs its migration and initialization against the existing private database, then updates CMS. The image build includes the Strapi admin panel. Watch the VPS's available RAM and I/O during this stage. CMS-only deployment does not run Medusa migrations.

### Storefront only

**Workstation**

```bash
./scripts/deploy/application.sh storefront --preflight-only
./scripts/deploy/application.sh storefront
```

Builds and updates Storefront using the existing publishable key and service endpoints. Backend, CMS, and their databases are outside this target's reconciliation scope.

### Full Application VPS rollout

**Workstation**

```bash
./scripts/deploy/application.sh full

# Equivalent pnpm command
pnpm deploy:application
```

Runs the Application rollout in order: Medusa migration and bootstrap, Backend, CMS, Storefront, then Nginx and public validation. Use it when the whole stack or its edge configuration is in scope. Built-in preflights run before deployment. For a separate read-only check, select `backend`, `cms`, or `storefront`; `full --preflight-only` is unsupported.

A scoped `--preflight-only` checks the **existing VPS checkout** against the expected commit, along with runtime inputs, the lock, private dependencies, MinIO access, and resources. If that commit is absent on the VPS, the check stops. The normal deployment launcher fetches the configured source through the server's operator-managed `origin` and fast-forwards its clean checkout before deploying. It runs its own preflights.

### Application rollout verification

**Application VPS**

```bash
sudo git -C /opt/pet-shop-application/repository rev-parse --short=12 HEAD
sudo docker ps --filter label=com.docker.compose.project=pet-shop \
  --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'

for service in backend cms storefront nginx; do
  sudo docker inspect --format '{{.Name}} {{.Config.Image}} {{.State.Health.Status}}' \
    "pet-shop-${service}-1"
done

sudo grep -E '^(BACKEND|BACKEND_MIGRATION|CMS|STOREFRONT)_(CURRENT_RELEASE|PREVIOUS_RELEASE|ROLLBACK_STATE)=' \
  /opt/pet-shop-application/runtime/successful-release.env
```

Compare the target's running `source-*` image tag with its recorded current release and confirm its health status is `healthy`. The Git checkout shows the source available on the server. After a scoped rollout, the other services can legitimately run earlier image tags.

**Workstation, public HTTPS**

```bash
# Storefront and Nginx edge
curl -fsSL --max-time 20 -o /dev/null -w 'Storefront HTTP %{http_code}\n' https://pawsland.ir/
curl -fsS --max-time 10 https://pawsland.ir/healthz

# Backend
curl -fsS --max-time 10 -o /dev/null -w 'Backend HTTP %{http_code}\n' https://panel.pawsland.ir/health

# CMS and its content route through the public edge
curl -fsS --max-time 10 -o /dev/null -w 'CMS HTTP %{http_code}\n' https://cms.pawsland.ir/_health
curl -fsS --max-time 15 -o /dev/null -w 'Articles HTTP %{http_code}\n' \
  'https://pawsland.ir/api/content/articles?pagination%5BpageSize%5D=1'

# WWW redirect and TLS
curl -fsSI --max-time 10 https://www.pawsland.ir/
```

Expect HTTP 200 on the homepage, Backend health, and articles; `ok` from the main-domain `/healthz`; and HTTP 204 from Strapi `/_health`. Verify affected customer or admin flows after the infrastructure checks pass. Use the existing payment configuration when testing wallet and checkout.

### Application logs and resource checks

**Application VPS**. Start with `ls` to match timestamps to the current run. Replace the log path in `tail -F` with the phase being monitored. Nginx phase logs exist when the rollout reaches that phase.

```bash
deploy_logs=/opt/pet-shop-application/logs
sudo ls -lt "$deploy_logs"

# Backend migration, build, and startup
sudo tail -n 120 "$deploy_logs"/{backend-migration-build,backend-migration,backend-build,backend-reconcile}.log

# CMS migration, build, and startup
sudo tail -n 120 "$deploy_logs"/{cms-build,cms-migration,cms-reconcile}.log

# Storefront and edge
sudo tail -n 120 "$deploy_logs"/{storefront-build,storefront-reconcile}.log
sudo tail -n 120 "$deploy_logs"/{nginx-bootstrap-reconcile,nginx-production-reconcile}.log

# Follow one build in a separate terminal
sudo tail -F "$deploy_logs/cms-build.log"

# Runtime logs, independent of the deployment phase logs
sudo docker logs --since 30m --tail 200 pet-shop-backend-1
sudo docker logs --since 30m --tail 200 pet-shop-cms-1
sudo docker logs --since 30m --tail 200 pet-shop-storefront-1
sudo docker logs --since 30m --tail 200 pet-shop-nginx-1
```

```bash
free -h
df -h /var/lib/docker
cat /proc/pressure/{cpu,io,memory}
sudo docker stats --no-stream
watch -n 3 free -h
```

Use the `available` column in `free` for usable RAM. The deployment resource preflight is an admission check and standard builds run sequentially. It does not impose a hard memory cap for a single build. Check memory headroom before CMS builds. If build output slows, compare recent log progress with CPU, disk activity, and memory pressure before deciding whether work has stalled. A pnpm line with `downloaded 0` and increasing `added` shows local installation progress. Keep only one deployment, build, migration, seed, or cleanup active at a time.

### Infrastructure deployment and checks

**Workstation**

```bash
./scripts/deploy/infrastructure.sh

# Equivalent pnpm command
pnpm deploy:infrastructure
```

Use this only for Infrastructure work. It configures and validates private PostgreSQL, Redis, and MinIO while preserving existing production data and credentials. Use the local launcher for remote convergence. Infrastructure has no separate read-only deployment target.

**Infrastructure VPS**

```bash
infra_root=/opt/pet-shop-infrastructure
sudo docker compose --env-file "$infra_root/.env.runtime" -f "$infra_root/compose.yml" ps --all
sudo docker compose --env-file "$infra_root/.env.runtime" -f "$infra_root/compose.yml" \
  logs --since 30m --tail 150 postgres redis minio
sudo ss -lntp | grep -E ':(5432|6379|9000|9001)([[:space:]]|$)'
free -h
df -h /var/lib/docker
```

Confirm the three services are healthy, PostgreSQL, Redis, and MinIO API listen on the configured private address, and MinIO Console listens on loopback. The launcher prints its validation report to the operator terminal. For private dependency verification from Application, use the relevant Application preflight.

### Standalone Backend migrations and seeds

**Workstation**

```bash
# Development database
./scripts/deploy/run-backend-migration.sh --local

# Production gate followed by an explicitly required migration
./scripts/deploy/run-backend-migration.sh --production --preflight-only
./scripts/deploy/run-backend-migration.sh --production
```

The migration runner uses the canonical Medusa migration command. Production uses the existing matching Backend migration image and the shared deployment lock. It does not build, pull, seed, or restart services. Backend and full application deployments already run the required migration sequence.

```bash
# Local target preview. No SSH or Docker execution
./scripts/deploy/run-backend-seed.sh --dry-run categories
./scripts/deploy/run-backend-seed.sh --dry-run locations

# Read-only category reconciliation preview on production
./scripts/deploy/run-backend-seed.sh categories --dry-run

# Run only the explicitly required registered seed
./scripts/deploy/run-backend-seed.sh categories
./scripts/deploy/run-backend-seed.sh locations
```

Only `categories` and `locations` are registered. The remote category preview needs the compiled dry-run support in the deployed migration image. The standalone migration and seed launchers stream their reports to your terminal. The Application deployer writes its migration phases to the protected log directory shown above. See [production seed details](docs/deployment/docker.md).

### Docker cleanup and release-record recovery

**Workstation**

```bash
./scripts/deploy/clean.sh
./scripts/deploy/clean.sh --apply

# Equivalent pnpm commands
pnpm cleanup:application
pnpm cleanup:application --apply
```

Review the first command's candidate report before applying. The combined cleanup removes eligible exited one-off containers and obsolete application images using the deployment lock. It preserves current and rollback images and keeps history for families without a proven rollback. See [Application VPS maintenance](docs/deployment/application-vps.md#reusable-deployment).

**Application VPS**, image-only maintenance if needed

```bash
cd /opt/pet-shop-application/repository
sudo env PETSHOP_RUNTIME_ENV_FILE=/opt/pet-shop-application/runtime/.env.runtime \
  bash scripts/deploy/application/maintenance/cleanup.sh --image-retention
```

Append `--apply` only after reviewing the preview. Image-only retention blocks if a service has no proven current and rollback pair. Use release-record reconciliation only for recovery when healthy running services and recorded releases diverge. It validates their live images and rebuilds the record.

```bash
cd /opt/pet-shop-application/repository
sudo env PETSHOP_RUNTIME_ENV_FILE=/opt/pet-shop-application/runtime/.env.runtime \
  bash scripts/deploy/application/maintenance/reconcile-release-state.sh
```

### TLS maintenance

**Application VPS**. Follow the [TLS staging and verification procedure](docs/deployment/tls-renewal.md#installation-and-validation) to prepare the reviewed artifact directory and test renewal. Run the installer from that directory. Enable the timer after the renewal and public TLS checks pass.

```bash
sudo bash ./install-tls-renewal.sh
sudo bash ./install-tls-renewal.sh --enable

sudo systemctl list-timers --all pet-shop-tls-renewal.timer
sudo systemctl show pet-shop-tls-renewal.service -p Result -p ExecMainStatus
sudo journalctl -u pet-shop-tls-renewal.service --since '2 days ago' --no-pager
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
