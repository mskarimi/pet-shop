# Application TLS renewal audit and remediation record

Audit and remediation date: 2026-11-15 (Asia/Tehran). **Essential remediation completed after the operator subsequently requested implementation.** The initial investigation respected the earlier no-server-change request and only added local documentation. The evidence table below describes that initial state; the acceptance record describes the later authorized changes. SSH/HTTP/TLS inspection can create normal access/audit logs.

## Policy and sources inspected

Read the repository operating guide, [deployment policy](policy.md), [Docker guide](docker.md), [Application guide](application-vps.md), [Infrastructure guide](infrastructure-vps.md), [environment inventory](environment-inventory.md), [Nginx guide](nginx.md), and [troubleshooting](troubleshooting.md) before planning remediation. Inspected the Application launcher, runtime derivation, remote deployment, shared Compose helper, health checks, production Compose, and both edge templates.

The Application VPS alone owns this work. Infrastructure databases, Redis, MinIO, credentials, Admin accounts, migrations, and seeds are outside scope. UFW is externally managed and must remain unchanged. Preserve strict SSH host verification and the existing deployment lock.

## Confirmed observations from the initial investigation

| Surface | Read-only evidence | Result |
| --- | --- | --- |
| Host | SSH with project-configured identity and strict known-host verification | Ubuntu 24.04.5 LTS; Application containers running |
| Certificate lineage | Public certificate metadata in `/etc/letsencrypt/live/pawsland.ir/cert.pem` | Let's Encrypt YE2; valid from 2026-08-09 10:42:43 UTC through **2026-11-07 10:42:42 UTC**; expired at audit time |
| Certificate names | X.509 SAN extension | `pawsland.ir`, `www.pawsland.ir`, `panel.pawsland.ir`, `cms.pawsland.ir` |
| Origin certificate | TLS handshake to `127.0.0.1:443` with main-domain SNI; compare SHA-256 fingerprint against disk | Served certificate and disk certificate match; this is not merely a missed reload of an already renewed file |
| External TLS | Normal certificate validation for all four hostnames | All four fail with `certificate has expired`; verification was not disabled |
| Public DNS | Resolver addresses for all four hostnames | All resolve to the Application public IPv4 at audit time; no Cloudflare edge address observed from this resolver |
| Renewal configuration | Allow-listed fields from `/etc/letsencrypt/renewal/pawsland.ir.conf` | Certbot configuration version 5.7.0, `authenticator = webroot`, production ACME server, all four names mapped to `/var/www/certbot` |
| Scheduler | All systemd timers/unit files, root/user crontab spool, system crontab and cron directory scan | No Certbot/ACME renewal timer or matching cron entry found; cron itself is active |
| Hooks | Listing of `/etc/letsencrypt/renewal-hooks/{deploy,pre,post}` | All empty; no configured renewal/deploy hook found in lineage configuration |
| Certbot runtime | Command lookup and existing Docker image inventory | No host `certbot` command found; `certbot/certbot:latest` image already present |
| Nginx mounts | Restricted Docker mount/Compose-label inspection | `/etc/letsencrypt` mounted read-only at `/etc/nginx/certs`; host `/opt/pet-shop-application/acme` mounted read-only at `/var/www/certbot` |
| Active HTTP configuration | Selected directives in running Nginx | All four hostnames have `/.well-known/acme-challenge/` served from `/var/www/certbot`, before normal redirects |
| External HTTP | GET for deliberately nonexistent challenge filename on all four hostnames | HTTP 404 without redirect; consistent with configured challenge routing, but **not proof of successful ACME validation** |
| Runtime configuration | File metadata and TLS-path allow-list only | `/opt/pet-shop-application/runtime/.env.runtime`, root-owned mode `0600`, production phase, matching certificate and webroot mounts |
| Exposure | `docker ps`, `ss -lntp` | Nginx publishes 80/443; no PostgreSQL/Redis/MinIO server observed among running containers/listeners |
| Firewall | `ufw status` | Inactive; left unchanged |

The host reported 2026-11-14 22:01 UTC during the first inspection, corresponding to 2026-11-15 in Tehran. No private keys, account keys, complete runtime environment, or credentials were printed.

## Likely cause and limits of the initial investigation

At the initial investigation, the deployment script issued a certificate with a one-off Docker `certonly --webroot` invocation only during initial HTTP bootstrap. Existing files are reused without an expiry check. No renewal scheduler or automated Nginx reload is implemented in the inspected deployment tooling. No matching renewal job was found in the inspected systemd and cron locations. Together, these observations make missing automatic renewal the likely cause of the expired certificate; they do not establish an exhaustive root cause. Custom scripts with unrelated names, external schedulers, and every possible historical renewal attempt were not investigated. A normal redeployment is not a certificate-recovery procedure.

Cloudflare DNS hosting does not establish that Cloudflare proxies these hostnames or renews the origin certificate. Its dashboard, proxy flags, SSL mode, Workers, WAF, and redirect rules were not accessed. The existing lineage uses HTTP-01, not DNS-01; retaining this method does not require a Cloudflare API token. The negative-path HTTP checks cannot replace a real staging ACME test.

## Task status after authorized implementation

The operator subsequently requested implementation of the documented tasks. Essential SSL maintenance was applied on Application under that authorization. Supplementary proposals remain outside the implemented scope.

### Completed investigation

- [x] Inspect policy, deployment implementation, server scheduling, certificate metadata, actual served TLS, mounts, and HTTP challenge routing.

### Essential remediation and acceptance

The following essential tasks have restored valid TLS and established a verified automatic renewal process.

- [x] **P0: Restore valid origin TLS.** Recheck current state, preserve root-only certificate/account backups, and acquire `/opt/pet-shop-application/deploy.lock` without overlapping deployment, build, migration, or seed work. Use the existing `pawsland.ir` lineage and all four SANs. Run staging renewal first, then production renewal after success. Do not force repeated issuance, use standalone mode, stop Nginx, or weaken TLS verification.
- [x] **P0: Load the recovered certificate.** Validate configuration with `nginx -t` in the existing Nginx container, then gracefully reload that container's Nginx. Verify the served fingerprint equals the new disk certificate and validate expiry, chain, hostname, and public HTTPS for all four names. Check main-domain `/healthz` and expected `www` redirect. Panel/CMS do not have a dedicated `/healthz` route in the inspected template; use their normal endpoints for HTTP checks.
- [x] **P1: Implement a repository-owned renewal maintenance helper.** Keep Docker Certbot and the current HTTP webroot method. Pin a reviewed image digest rather than relying on mutable `latest`; the installed image observed was `certbot/certbot@sha256:34ee91d2f43008eb78a007d22f23ed4b2eaa9a454cb27ca2c042b49527a695b4`. Reconfirm that artifact before use. Bind host `/opt/pet-shop-application/acme` read-write to Certbot `/var/www/certbot` and host `/etc/letsencrypt` read-write to Certbot `/etc/letsencrypt`. Nginx retains its current read-only mounts. Use a deterministic utility-container name, bounded execution, no published ports, and exact-container cleanup only.
- [x] **P1: Make reload and failure recovery reliable.** Certbot success/no-op both return zero, so exit status alone cannot detect replacement. Compare the certificate before/after, or use a successful deploy hook to create a restricted host-visible marker. Run `nginx -t` and reload on the host after successful issuance. Do not run host Docker commands inside a stock Certbot hook container or mount the Docker socket into Certbot. Independently reconcile served and disk fingerprints so a failed reload is retried even when the next renewal is a no-op. Treat configuration/reload/verification failures as failures of the maintenance job.
- [x] **P1: Install exactly one systemd oneshot service and timer.** Schedule checks twice daily with randomized delay and `Persistent=true`; enable only after validation. Use the same deployment lock, bounded timeout, retryable reporting for lock contention, explicit executable paths, and `COMPOSE_PARALLEL_LIMIT=1` if Compose is used. Keep secrets out of units/logs. Reload only Nginx; never rebuild/reconcile application services or run a full deployment to renew SSL.
- [x] **P1: Validate failure handling in an isolated test environment.** Cover successful renewal, not-due no-op, ACME failure, occupied deployment lock, failed `nginx -t`, failed reload followed by recovery, and idempotent timer installation without duplicate cron jobs using isolated fixtures or an isolated test stack. Never intentionally break ACME, Nginx configuration/reload, or hold the production deployment lock to inject a failure. Validate unit syntax locally before installation.
- [x] **P1: Record production acceptance evidence after authorized installation.** Use successful staging validation, the required real renewal/reload, and read-only checks of enabled/active state, next timer trigger, last job result, and valid publicly served certificates for every SAN. A staging ACME test on the Application VPS is a controlled write operation requiring authorization; it is distinct from isolated failure-injection tests. Staging success alone does not prove production replacement or reload.
- [x] **P1: Document the implemented operating procedure.** Update the Application/Nginx guides with the actual helper, protected runtime path, timer/journal inspection, bounded manual invocation, image-update ownership, and recovery from ACME/reload failure. These instructions are part of completing automatic renewal; independent alert delivery is optional below.

### Supplementary proposals — separate follow-up scope

These improvements are optional follow-up work, not prerequisites for accepting restored TLS and working automatic renewal. Their inclusion does not authorize implementation or server changes.

- [ ] **P2: Add independent expiry/failure alerts.** Choose an explicit recipient/channel with the operator before configuring delivery. Do not create a Codex automation as a substitute for server renewal.
- [ ] **P2: Improve deployment admission checks.** Replace certificate-existence-only assumptions with expiry awareness and a clear blocker/recovery instruction. This extends deployment behavior beyond the renewal fix and should be reviewed separately.
- [ ] **P2: Review first-issuance behavior for proxied Cloudflare operation if required.** Revisit the DNS-equals-origin check only when that operating mode is requested or confirmed necessary; never disable proxying or change DNS automatically.

## Implemented command contract

The implementation must preserve this mapping:

```text
Host certificate configuration: /etc/letsencrypt
Certbot certificate configuration: /etc/letsencrypt
Host challenge webroot: /opt/pet-shop-application/acme
Certbot and Nginx challenge webroot: /var/www/certbot
Certificate name: pawsland.ir
Renewal command inside the utility container: renew --cert-name pawsland.ir --non-interactive
Staging test: same renewal invocation with --dry-run
Shared lock: /opt/pet-shop-application/deploy.lock
Compose source: /opt/pet-shop-application/repository/compose.production.yml
Protected runtime: /opt/pet-shop-application/runtime/.env.runtime
Existing Nginx service/container: nginx / pet-shop-nginx-1
Validation in existing Nginx: nginx -t
Graceful reload in existing Nginx: nginx -s reload
```

During the **initial read-only inspection**, even `renew --dry-run` was intentionally not run because it can create challenge files, logs, locks, and ACME requests. No image pull/container creation, service/timer installation, renewal, reload, restart, backup write, or DNS change was performed in that initial phase. Staging validation, certificate renewal, graceful reload, backups, and service/timer installation were later performed under the implementation request, as recorded below. The first runtime-path probe used the obsolete top-level `.env.runtime` path; it was absent. The correct protected file under `runtime/` was then verified. Remote `rg` was unavailable for one source lookup; the lock contract was inspected in the local deployment source instead.

## Reference behavior

[Certbot renewal documentation](https://eff-certbot.readthedocs.io/en/stable/using.html#renewing-certificates) describes reuse of the existing renewal configuration, staging tests, and success-only deploy hooks. [Certbot automated renewal](https://eff-certbot.readthedocs.io/en/stable/using.html#automated-renewals) documents scheduling. [Cloudflare edge certificates](https://developers.cloudflare.com/ssl/edge-certificates/) describes the visitor-facing certificate, which must be distinguished from the origin certificate inspected here.

## Validation of this documentation change

No application code, API contract, migration, or seed changed. Documentation links, shell syntax, 20 isolated maintenance tests, and `git diff --check` passed. Production unit verification, staging validation, recovery, and timer acceptance are recorded below.


## Authorized implementation and acceptance evidence

The essential implementation is documented in [automatic TLS renewal](tls-renewal.md). Source artifacts are `scripts/deploy/application/maintenance/renew-tls.py`, `install-tls-renewal.sh`, and the dedicated `systemd/` units; isolated fixtures live in `scripts/deploy/application/tests/test_tls_renewal.py`.

- Local validation: all **20 isolated tests passed**. They cover no-op behavior, failed ACME/configuration/reload, reload recovery, deployment contention, timeout handling, exact-owned-container cleanup, mount validation, staging behavior, and installer idempotency. No production failure was intentionally injected.
- Code review: two independent reviewers identified global Certbot configuration loading and ambiguous-container/failed-stop cleanup paths. The helper now uses `--config /dev/null` with explicit ACME servers, validates the existing webroot/CA mapping, and recovers only a full container ID proven by a unique invocation label and image identity. Bounded exact cleanup is attempted after stop failure. Reviewers confirmed their findings addressed.
- Installation: reviewed artifact hashes matched on Application. Files were installed under `/opt/pet-shop-application/maintenance/tls/`, outside the deployed Git checkout. `systemd-analyze verify` passed before installation; the timer remained disabled during recovery. Reinstallation with `--enable` preserved one service and one timer.
- Backup: a pre-staging `/etc/letsencrypt` archive was preserved at `/opt/pet-shop-application/backups/tls/pre-maintenance-20261115.tar.gz`, root-owned mode `0600`. Per-generation production backups also remain under the root-only TLS backup directory. Backup contents were not printed.
- ACME: the pinned, already-present Docker image completed explicit staging renewal successfully, then renewed the real existing `pawsland.ir` lineage with all four names. No image pull, forced issuance, DNS change, or new API credential was required.
- Certificate: new expiry **2027-02-12 21:16:48 UTC** (2027-02-13 00:46:48 Tehran). SHA-256 fingerprint: `10:AB:00:81:2A:36:48:35:51:62:E1:4A:4B:A3:2E:12:E9:11:47:C9:5C:20:06:98:DB:07:58:BF:C0:1A:02:5C`.
- Nginx: configuration validation succeeded and a graceful reload loaded the new certificate. Verified TLS handshakes for all four origin names matched disk. Existing `listen ... http2` deprecation warnings were observed; they did not fail validation and no unrelated configuration change was made.
- External acceptance: normal public certificate validation passed for all four names and their fingerprints matched origin. Main `/healthz`: **200**; `www` `/`: **301** to the main HTTPS domain; panel `/app`: **200**; CMS `/admin`: **200**.
- Scheduling: `pet-shop-tls-renewal.timer` is **enabled and active**, persistent, with `00,12:00:00 UTC` checks and up to 30 minutes randomized delay. The first explicit service execution succeeded at 2026-11-14 22:16:04 UTC with `Result=success`, `ExecMainStatus=0`; it confirmed a renewal no-op and no unnecessary reload. At inspection the next automatic trigger was **2026-11-15 00:03:55 UTC / 03:33:55 Tehran**. This is the scheduled next run, not evidence that a timer-triggered run has already occurred.
- Cleanup and isolation: no named Certbot utility remained. All four original application container IDs remained unchanged and healthy. Nginx kept running; no application build/restart, migration, seed, Infrastructure change, or credential reset was performed. UFW remained inactive. Logs are root-only (`0700` directory, `0600` file).

The timer runs the reviewed maintenance helper independently of application deployment. Optional alert delivery, deployment expiry admission checks, and Cloudflare proxy-mode review remain unchecked above.
