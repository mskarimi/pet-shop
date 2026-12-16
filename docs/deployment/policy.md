# Deployment Policy

This policy applies to every project deployment role and environment, including Infrastructure VPSes, Application VPSes, replacements, and future server pairs.

## Firewall ownership

UFW is externally managed host configuration. Project deployment automation may inspect it read-only with `sudo ufw status` or `sudo ufw status verbose`, but never enables, disables, resets, or changes its rules. In particular, deployment tooling must not run `ufw enable`, `ufw disable`, `ufw reset`, `ufw allow`, `ufw deny`, `ufw delete`, or change UFW defaults.

An inactive UFW stays inactive. An active UFW stays active with its existing rules. If diagnostics or a connectivity check proves an externally managed firewall blocks a required path, stop that affected deployment step and report the conflict; do not work around it by changing UFW.

## Service isolation and validation

Firewall state never compensates for an incorrect Docker bind. Infrastructure deployment must first confirm its configured private IP exists using `ip -br addr` and `ip route`; it must block rather than bind sensitive services to a public address.

- PostgreSQL publishes only on the Infrastructure private IP, restricts clients with `listen_addresses` and `pg_hba.conf`, and uses separate application roles.
- MinIO API publishes only on that private IP; its Console is loopback-only unless explicitly approved otherwise.
- Redis is Infrastructure-only, private-only, authenticated, persistent, and resource-constrained. It is required only for Medusa production session/event/workflow responsibilities, binds only to the Infrastructure private IP, uses `maxmemory-policy noeviction`, and is never published or run on an Application VPS.
- The **Infrastructure VPS owns PostgreSQL, Redis, and MinIO only**. The **Application VPS owns Medusa, Strapi, Storefront, Nginx, and temporary application migration/utility containers only**. Never create PostgreSQL, Redis, or MinIO containers, volumes, networks, or listeners on the Application VPS.
- Before Application deployment, preflight must prove local PostgreSQL/Redis/MinIO are absent and that PostgreSQL, Redis, and MinIO are reachable at the Infrastructure VPS **private** address. An attempted local infrastructure provision or a public-endpoint fallback is a hard stop.
- `DATABASE_URL`, Strapi database host, `REDIS_URL`, and both Medusa/Strapi S3 endpoints must resolve to the Infrastructure private service address; they must never resolve to Application-local storage/data services, `localhost`, or a public Infrastructure address where the private route exists.
- Application deployments use the approved Docker/Nginx exposure architecture independently of UFW. Public-port provider/OS firewall decisions are external unless explicitly authorized.

Every deployer inspects `docker ps`, safe `docker inspect` port-binding data, and `ss -lntp`. It blocks unexpected `0.0.0.0`, `:::`, or public-IP bindings for sensitive services. Preserve strict SSH host-key verification and existing SSH policy; do not use UFW to solve SSH scanner or `MaxStartups` problems.

## Proven production contract

This is the only production topology. The current Infrastructure private host is `10.0.0.215`: PostgreSQL `:5432`, Redis `:6379`, and MinIO API `:9000` are private-only; MinIO Console is `127.0.0.1:9001`. Infrastructure owns only PostgreSQL 18, Redis, and MinIO. Application owns Medusa, Strapi, Storefront, Nginx, the `pet-shop-backend-migration:source-*` utility image, and a short-lived `minio/mc` client when preflight needs it. The current proven migration artifact is `pet-shop-backend-migration:source-6d07ce7bd8e9`; it is an example, not a future fixed tag.

Application preflight must hard-stop if a local PostgreSQL, Redis, or MinIO **server** container, volume, network/listener, or Console listener exists. It must allow `minio/mc`, then authenticate both scoped identities against the private MinIO endpoint, verify each fixed bucket, deny cross-bucket access, use one deterministic named utility container with a 30-second timeout, and remove that exact container with bounded cleanup. No broad Docker cleanup is permitted.

Application runtime routes both databases to `pet-shop-backend`/`pet-shop-strapi` through their matching non-superuser LOGIN roles, Redis to the authenticated private endpoint (the current ACL username is `default`), and both S3 clients to private MinIO with separate bucket-scoped credentials. `localhost`, `127.0.0.1`, Application-local data services, and public Infrastructure fallbacks are forbidden.

Normal deployment reuses Infrastructure data, credentials, Admin accounts, and seeded data. It must not reset PostgreSQL/Redis/MinIO, rotate Infrastructure credentials, create/duplicate/reset Admins, or run sample/demo/full-data seeds. Fresh provisioning or an explicit reset alone may initialize infrastructure, generate/rotate credentials, create the two Admin accounts, and run the minimal Medusa bootstrap plus canonical `categories` and `locations` seeds. Every provisioned/rotated credential requires authentication with the exact configured value before reporting success.

Only one `remote-deploy.sh` process, image build, migration/bootstrap/seed job, or MinIO preflight may run at once. The shared lock and exact active-work scan block a new run if a prior Compose/migration process remains. `COMPOSE_PARALLEL_LIMIT=1` is mandatory. A slow build is not stalled on elapsed time alone: inspect its process tree, CPU, I/O, recent logs, BuildKit state, and any active database work before any exact-PID intervention. Never use `pkill` or `killall`.

Application deployment targets are scope-aware. `full` and `backend` run the required Medusa migration/bootstrap sequence; `storefront` and `cms` retain the read-only topology, private-endpoint, lock, runtime, resource, and MinIO preflights but must not mutate Medusa database state. A scoped rollout builds/reconciles only its selected service unless a changed edge configuration explicitly requires Nginx reconciliation.

Release-provenance cleanup retains each application image family's current successful service release plus one immediately previous valid rollback release: backend and backend-migration advance together for a backend target; CMS and Storefront advance only for their own target. The protected runtime has per-service image tags, and the authoritative successful-release record is written only after target validation. If any service lacks both proven retained releases, `--image-retention` stops without deletion. The separate `--image-history` mode is conservative historical housekeeping rather than rollback provenance: for each application family it retains every image ID referenced by any running or stopped container and the newest unreferenced `source-*` creation generation; only strictly older, exact, globally unprotected image IDs may be removed. It must preserve all equal newest timestamps and any image ID with a non-target alias. `docker system prune -a`, volume/network prune, blind image deletion, dangling-image cleanup, BuildKit cache removal, and unlimited `source-*` retention are forbidden. Protected runtime files stay mode-restricted and out of Git, docs, logs, Dockerfiles, Compose source, and application source.

## Resource-constrained Application VPSes

Application deployment favors convergence over speed. It establishes one strict SSH ControlMaster TCP connection and multiplexes transfer, remote execution, and validation over it. Admission retries are sequential and bounded; deployment never changes `sshd`, provider limits, or `MaxStartups`.

Application image builds, database migrations, Redis/MinIO checks, service starts, and public HTTP checks are sequential. The deployer sets `COMPOSE_PARALLEL_LIMIT=1`, performs a lightweight memory/disk/Docker resource preflight before source builds, and blocks rather than starting resource-heavy concurrent work on an insufficient host. Redis remains Infrastructure-only.

Before source builds, the deployment runner requires at least 1,536 MiB of available RAM. On hosts below 6 GiB of RAM, it also requires 5,632 MiB of combined available RAM and free swap. The runner checks again before each sequential image build. Provision swap separately as host configuration when needed. The deployment runner leaves swap and host memory settings under operator control.

## Initial Medusa RBAC cutover

Medusa's first RBAC script migration can assign the Super Admin wildcard to every existing Admin user. Keep the entire public Admin origin closed from before migration until all existing role assignments have been reconciled and independently verified.

1. Inventory active Admin user IDs and approve the expected roles and exact Super Admin membership before migration. Keep operator access to the Application VPS established.
2. On the Application VPS, create the empty marker `$ACME_WEBROOT/.medusa-admin-rbac-cutover` using the active protected runtime's ACME webroot. Stage the reviewed source containing the gate and reconcile **Nginx only** from the Application checkout with `NGINX_PHASE=production COMPOSE_PARALLEL_LIMIT=1 docker compose --env-file /opt/pet-shop-application/runtime/.env.runtime -f compose.production.yml up -d --wait --no-deps --force-recreate nginx` before deploying the RBAC Backend. Check the public panel origin over HTTPS. `/app`, `/admin/users/me`, and `/auth/user/emailpass` must return HTTP 503 with body `Medusa Admin RBAC cutover`, including for an existing Admin session. Verify Storefront health and confirm Backend has no published host port. Stop if any public route can reach Admin or Admin authentication.
3. Deploy Backend through the standard runner. Its initial RBAC check requires the gate's exact HTTPS response before migration. Leave the marker in place across retries and any Nginx replacement. During reconciliation, use only a trusted operator connection from the Application VPS to the private Backend, such as an SSH loopback tunnel to the Backend container. Use the existing Super Admin and Medusa role APIs over that connection. Assign approved ordinary roles first, then remove unintended Super Admin links. Grant the wallet resolution and wallet adjustment policies only to approved operators. Keep the Backend port private.
4. Read back the live user-to-role links and effective policies, including inherited wildcard access. Compare with the approved inventory. Verify the intended Super Admin can manage roles, an ordinary Admin keeps their expected access and is denied wallet resolution, and a selected operator has recheck and reject access with approve denied. If any check fails, leave the marker in place and resolve through the private connection. Keep the gate closed if reverting the application until the role state is verified.
5. After verification, remove the marker and confirm the public Admin origin responds normally. Test expected access with an existing ordinary session. Record the role reconciliation and reopening checks in the release log.
