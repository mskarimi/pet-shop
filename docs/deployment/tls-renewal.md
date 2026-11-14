# Automatic Application TLS renewal

The Application VPS renews its existing four-host Let's Encrypt certificate with Docker Certbot and HTTP-01 webroot validation. Nginx keeps running and mounts certificates and the challenge webroot read-only. Certbot alone receives write access to those host directories. Cloudflare DNS hosting does not require a DNS API token for this method.

Follow [deployment policy](policy.md). This maintenance does not run application deployment, migrations, seeds, Infrastructure operations, DNS changes, or firewall changes. Failure-injection tests belong in local fixtures or an isolated test stack, never on production.

## Artifacts and ownership

The source lives under `scripts/deploy/application/maintenance/`: `renew-tls.py`, `install-tls-renewal.sh`, and `systemd/pet-shop-tls-renewal.{service,timer}`. The explicit installer copies the helper and literal dotenv reader into `/opt/pet-shop-application/maintenance/tls/`, outside the deployed Git checkout. A normal application deployment does not install or replace these maintenance artifacts.

Configuration comes from root-only `/opt/pet-shop-application/runtime/.env.runtime`. The helper uses its public-domain and TLS mount values without shell evaluation or logging the complete environment. The current lineage is `pawsland.ir`, covering the main domain, `www`, panel, and CMS. The host challenge directory is `/opt/pet-shop-application/acme`, mounted at `/var/www/certbot`; host `/etc/letsencrypt` is mounted at `/etc/nginx/certs` in Nginx and `/etc/letsencrypt` in Certbot.

The reviewed Certbot image is pinned by digest in the helper. It must already exist locally; maintenance never pulls it. The operator owns reviewed image upgrades and controlled root-only TLS backup retention. Never remove the pinned image as generic application-image housekeeping.

## Execution contract

The helper takes the shared `/opt/pet-shop-application/deploy.lock` and refuses overlapping deployment work. It validates the running Nginx identity and mount mapping, backs up certificate/account configuration before production renewal, and starts one bounded, deterministically named Certbot utility container with no public ports or Docker socket mount. Cleanup addresses only that exact owned utility.

Certbot renews the existing lineage when due. A successful no-op does not require a reload when the served certificate already matches disk. When certificates differ, including after a previous failed reload, the helper tests Nginx configuration, gracefully reloads Nginx, and verifies the new origin certificate for every hostname. Failed ACME, configuration, reload, and verification steps produce a failed job. Lock contention is retryable and must not be reported as successful renewal.

`--dry-run` uses the staging ACME server and does not deploy a staging certificate or reload Nginx. It still writes challenge/log/account state and requires authorization on production. `--verify-only` checks the current origin certificate without renewing or reloading it. Public validation is also required after initial recovery; origin validation alone does not check the external DNS/proxy path.

## Installation and validation

Run the narrow local checks before transferring only reviewed maintenance files through the established strict SSH connection:

```sh
python3 -m unittest discover -s scripts/deploy/application/tests -p 'test_tls_renewal.py'
bash -n scripts/deploy/application/maintenance/install-tls-renewal.sh
git diff --check
```

Transfer `renew-tls.py`, `install-tls-renewal.sh`, the `systemd/` directory, and `scripts/deploy/shared/dotenv.py` (as adjacent `dotenv.py`) to a root-only staging directory outside the deployed checkout. Use the installer to stage the helper and units without enabling the timer. It validates unit syntax with `systemd-analyze verify` before installation. Preserve a root-only backup of `/etc/letsencrypt` under the shared deployment lock before the first staging test because staging may add ACME account state.

From that reviewed staging directory on Application, run these steps sequentially:

```sh
sudo bash ./install-tls-renewal.sh
sudo /usr/bin/python3 /opt/pet-shop-application/maintenance/tls/renew-tls.py --dry-run
sudo /usr/bin/python3 /opt/pet-shop-application/maintenance/tls/renew-tls.py
sudo /usr/bin/python3 /opt/pet-shop-application/maintenance/tls/renew-tls.py --verify-only
```

Then verify normal public TLS for all four hostnames (without `-k` or another verification bypass), main-domain `/healthz`, and the `www` redirect. Panel/CMS can be checked at their normal routes. Only after those checks succeed, activate and exercise the schedule:

```sh
sudo bash ./install-tls-renewal.sh --enable
sudo systemctl start pet-shop-tls-renewal.service
```

Reinstallation preserves a single service/timer and creates no cron entry. The first explicit service start also exercises the no-op path after certificate recovery. Inspect its result and the future timer trigger using the commands below.

## Routine operation

On the Application VPS, inspect scheduling and the last result with:

```sh
sudo systemctl is-enabled pet-shop-tls-renewal.timer
sudo systemctl is-active pet-shop-tls-renewal.timer
sudo systemctl list-timers --all pet-shop-tls-renewal.timer
sudo systemctl show pet-shop-tls-renewal.service -p Result -p ExecMainStatus
sudo journalctl -u pet-shop-tls-renewal.service --since '2 days ago' --no-pager
```

The timer checks twice daily with randomized delay and persistence across downtime. Check the actual next trigger rather than assuming an exact minute. An inactive oneshot service after success is normal; its `Result` and `ExecMainStatus` must show success while the timer remains active.

For a bounded manual production check, run the same oneshot service and inspect its result:

```sh
sudo systemctl start pet-shop-tls-renewal.service
sudo systemctl show pet-shop-tls-renewal.service -p Result -p ExecMainStatus
```

Do not run a full application deployment to renew a certificate. If the deployment lock is occupied, inspect the legitimate work and retry after completion. Do not terminate it or change lock ownership to bypass contention. For ACME failures inspect protected maintenance logs and HTTP challenge reachability for every SAN; preserve existing DNS/proxy/firewall state. For configuration/reload failures fix the specific cause, then rerun the helper: it reconciles served versus disk certificates even when Certbot has nothing new to issue.

Do not restore an expired certificate as a normal rollback. Retain the root-only backup for targeted recovery of damaged certificate/account state. Do not print private keys or backup contents in operational logs.

Independent expiry/failure alert delivery and changes to application deployment admission are optional follow-up work. See the [initial audit and task record](tls-renewal-audit-2026-11-15.md) for dated observations and implementation acceptance.

The renewal and staging semantics follow [Certbot's renewal guide](https://eff-certbot.readthedocs.io/en/stable/using.html#renewing-certificates); persistence and scheduling follow [systemd timer behavior](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html).
