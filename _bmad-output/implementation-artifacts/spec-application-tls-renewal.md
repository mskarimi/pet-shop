---
title: 'Restore Application TLS and automatic renewal'
type: 'bugfix'
created: '2026-11-15'
status: 'done'
baseline_commit: '07b344fe7f4ed1ca6ac1057fc1188f9b9c12fbda'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="user requested implementation of the reviewed essential audit tasks">

## Intent

**Problem:** All four Application hostnames serve an expired certificate. The Docker issuance path has no automatic renewal scheduler or Nginx reload mechanism.

**Approach:** Implement the essential tasks approved in `docs/deployment/tls-renewal-audit-2026-11-15.md`: recover the existing lineage, implement a tested renewal helper and idempotent systemd installation, activate it on Application, and verify origin/public TLS. Optional alerts and deployment-admission changes remain deferred.

## Boundaries & Constraints

**Always:** Strict SSH trust; shared Application deployment lock; single bounded Certbot utility; existing four-SAN HTTP webroot lineage; pinned already-present image; read-only Nginx mounts; root-only backups/logs; configuration test before graceful reload; retry served/disk mismatch on subsequent no-op; record timer and certificate acceptance evidence. Tests inject failures only locally. The latest user request authorizes SSL maintenance on Application, superseding the earlier inspection-only phase for these essential tasks.

**Ask First:** Changing DNS/proxy mode, new credentials, or destructive recovery outside SSL maintenance.

**Never:** Change UFW, Infrastructure services/data/accounts, application images, application environment, source checkout/ref, migrations/seeds, or SSH policy; stop Nginx; mount Docker socket into Certbot; disable TLS validation for acceptance; force repeated issuance; install optional alert delivery.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
| --- | --- | --- | --- |
| Renewal | Expired lineage | Backup, renew using mounted webroot, validate and reload, verify all SANs | Fail with bounded redacted diagnostics |
| No-op | Valid disk/served match | No unnecessary reload | Successful job |
| Reload recovery | Valid disk differs from served | Test/reload even if renewal no-op | Fail job and retry on next scheduled attempt |
| Busy | Deployment lock held or active work | No container or renewal | Retryable failure, documented manual retry |
| ACME failure | Nonzero container status | No unsafe reload, report failure | Exact utility cleanup, no broad cleanup |
| Invalid config | Nginx validation fails | No reload | Failed job |
| Failed reload | Reload fails or old fingerprint persists | Job fails | Next run reconciles again |
| Staging | `--dry-run` | Test ACME, do not deploy staging cert or reload | Nonzero on failed validation |
| Installation | Same artifact installed twice | Same dedicated paths, one service/timer | No duplicate cron, local unit verification |

</frozen-after-approval>

## Active Implementation Constraints

- Affected applications: deployment maintenance only; no application source or API changes.
- Instructions reviewed: root `AGENTS.md`, `_bmad/custom/project-rule-enforcement.md`; no nested deployment instructions found.
- Documentation: deployment policy, Application/Infrastructure/Docker/Nginx guides, audit, protected environment inventory, troubleshooting.
- Local patterns: `application/maintenance/cleanup.sh`, `remote-deploy.sh` shared `/opt/pet-shop-application/deploy.lock`, `shared/dotenv.py` literal configuration reader; no shell-evaluation of protected input.
- Keep helper independent of checkout rollout: install only reviewed maintenance artifacts under `/opt/pet-shop-application/maintenance/tls/`; do not make deployed repository dirty.
- Test narrow failure paths and unit installation with local fixtures, then record real acceptance and `git diff --check`.

## Code Map

- `scripts/deploy/application/maintenance/renew-tls.py` — stdlib-only bounded renewal/reconciliation CLI.
- `scripts/deploy/application/maintenance/install-tls-renewal.sh` — idempotent explicit installer; verify units before enabling.
- `scripts/deploy/application/maintenance/systemd/pet-shop-tls-renewal.{service,timer}` — oneshot and twice-daily persistent randomized schedule.
- `scripts/deploy/application/tests/test_tls_renewal.py` — isolated subprocess/TLS/config fixtures including installation idempotency.
- `docs/deployment/nginx.md`, `application-vps.md` — canonical operating procedure and runtime path.
- `docs/deployment/tls-renewal-audit-2026-11-15.md` — historical observations plus implementation/production evidence.

## Tasks & Acceptance

**Execution:**
- [x] Add helper, units, installer, and meaningful local failure-handling tests.
- [x] Test locally and review; preserve unrelated audit document changes.
- [x] Recheck Application state, backup TLS configuration, stage reviewed helper outside checkout, validate units, run staging/production renewal and enable timer.
- [x] Verify all SANs, served/disk fingerprints, next trigger and last result; update docs and audit.

**Acceptance Criteria:**
- Given the expired four-SAN lineage, when authorized maintenance succeeds, then all four public TLS handshakes validate with a new expiry and origin matches disk.
- Given the installed timer, when inspected after activation, then exactly one enabled active persistent timer has a future trigger and its latest service run succeeded.
- Given injected failure states in local fixtures, when the helper runs, then no prohibited reload, concurrent renewal, broad deletion, or false success occurs.
- Given implementation, when deployment/runtime state is compared, then only TLS artifacts, backups, maintenance files and units change; application containers remain running.

## Spec Change Log

## Verification

- `python3 -m unittest discover -s scripts/deploy/application/tests -p 'test_tls_renewal.py'`.
- `bash -n scripts/deploy/application/maintenance/install-tls-renewal.sh` and local/isolated unit verification where systemd is available.
- Strict SSH production checks, normal verified public TLS and HTTP checks, and `git diff --check`.

## Project Rule Compliance

Policy translates to a shared lock, sequential bounded utility execution, no UFW/DNS/Infrastructure changes, explicit artifact-only installation and root-only certificate backup. Existing audit edits belong to this same user-authorized work and are preserved. The reviewed audit and explicit implementation request provide approval for the essential plan; no extra confirmation checkpoint is needed. Server operations occur only for the requested maintenance after local implementation/review.


## Completion evidence

All 20 isolated tests passed; shell syntax, documentation links, and diff whitespace checks passed. Two independent review passes identified global config and utility cleanup gaps; fixes and regression tests were verified by their reviewers. Application unit verification, staging ACME, real renewal, graceful Nginx reload, all four public TLS handshakes, and HTTP acceptance passed. Timer enabled/active with next trigger and successful manual service result recorded in the audit. No application container IDs changed. No UFW, Infrastructure, DNS, credentials, migrations, or seeds changed. Optional P2 tasks remain deferred as requested.

## Project Rule Compliance — completion

- Affected scope: deployment maintenance only; no application/API contract edits.
- Policy applied through shared exclusive lock, pinned existing utility image, bounded sequential commands, exact owned cleanup, private backup/logs, and read-only topology inspection.
- Installation used reviewed independent maintenance artifacts, leaving deployed checkout and protected runtime unchanged.
- Validation: 20 local fixtures, two code reviewers, actual systemd syntax verification and origin/public TLS acceptance. Failure injection remained isolated.
- Workflow exceptions: existing user-reviewed audit plus explicit implementation request supplied plan approval; unrelated confirmation was not requested. The local Python customization resolver lacked `tomllib`, so documented defaults/team overrides were resolved manually. Systemd syntax verification used the target's installed systemd before unit installation because the workstation has no systemd.

## Suggested Review Order

- Start with orchestration, locking, and existing-lineage checks.
  [renew-tls.py:217](../../scripts/deploy/application/maintenance/renew-tls.py#L217)
- Inspect pinned Certbot execution and exact utility ownership recovery.
  [renew-tls.py:146](../../scripts/deploy/application/maintenance/renew-tls.py#L146)
- Check no-op reconciliation and validated origin TLS after graceful reload.
  [renew-tls.py:199](../../scripts/deploy/application/maintenance/renew-tls.py#L199)
- Review explicit installation and twice-daily persistent schedule.
  [install-tls-renewal.sh:15](../../scripts/deploy/application/maintenance/install-tls-renewal.sh#L15)
  [pet-shop-tls-renewal.timer:4](../../scripts/deploy/application/maintenance/systemd/pet-shop-tls-renewal.timer#L4)
- Inspect isolated failure tests and installation idempotency.
  [test_tls_renewal.py:23](../../scripts/deploy/application/tests/test_tls_renewal.py#L23)
- Read the operating procedure and recorded production acceptance.
  [tls-renewal.md](../../docs/deployment/tls-renewal.md)
  [tls-renewal-audit-2026-11-15.md](../../docs/deployment/tls-renewal-audit-2026-11-15.md)
