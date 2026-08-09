---
title: 'Production Backend Seed Runner'
type: 'feature'
created: '2026-08-09'
status: 'in-review'
baseline_commit: '81a1fb39c9138ba1604184c9839f2c73ad6ca955'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/backend/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/docs/deployment/docker.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Running an approved production Medusa seed currently requires rediscovering that the Application VPS host has no Node/pnpm and that the generated production runtime contains compiled `.js` seed artifacts while its package scripts may point to source `.ts` files.

**Approach:** Add one allow-listed deployment runner that uses the existing Application VPS SSH/Compose/runtime conventions to execute exactly one compiled backend seed through the existing `backend-migration` image. Document the contract and make it an enforced agent rule.

## Boundaries & Constraints

**Always:** Resolve the existing protected Application runtime and canonical Compose image/tag configuration; use one SSH ControlMaster, `COMPOSE_PARALLEL_LIMIT=1`, a short-lived `backend-migration` container with `--rm --no-deps -T`, and `pnpm exec medusa exec` from `/workspace/apps/backend/.medusa/server`. Allow only `categories` and `locations`, mapped respectively to `./src/migration-scripts/product-category-seed.js` and `./src/modules/location/seed.js`. Preflight the requested name, runtime file, canonical image, and compiled artifact; never print secrets. Normal use runs one seed exactly once.

**Ask First:** Registering a new production seed whose idempotency, compiled artifact, or safe reconciliation contract has not been established; any action that would build/rebuild an image, run a migration, deploy an application, or alter Infrastructure.

**Never:** Accept arbitrary commands/paths, use `eval`, run aggregate/sample/demo seeds, execute generated package seed scripts, install host Node/pnpm/dependencies, mutate `.env.*`, UFW, Infrastructure, or local Redis, or prune/remove application containers, volumes, or active images.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Approved seed | `categories` or `locations`; image/artifact present | Render then execute one mapped compiled `.js` command in the migration image | Propagate non-zero Medusa result without retrying |
| Unknown seed | any other argument | Fail before SSH/container execution | Clear allow-list error |
| Missing image/artifact/runtime | valid seed but preflight fails | Execute nothing | Clear message that normal image/deployment lifecycle must provide it |
| Dry run | `--dry-run <seed>` | Render safe target/image/artifact/command only | Never launch Medusa or mutate data |

</frozen-after-approval>

## Code Map

- `scripts/deploy/application.sh` -- canonical strict SSH ControlMaster and protected runtime source.
- `scripts/deploy/run-backend-seed.sh` -- new local/operator production seed runner.
- `compose.production.yml` -- canonical `backend-migration` image/runtime contract.
- `docs/deployment/docker.md` -- canonical compact production seed operation documentation.
- `AGENTS.md` and `_bmad/custom/project-rule-enforcement.md` -- future-agent operating policy.

## Tasks & Acceptance

**Execution:**

- [x] `scripts/deploy/run-backend-seed.sh` -- add the strict allow-listed runner and dry-run/preflight behavior.
- [x] `docs/deployment/docker.md` -- document the compiled-artifact production seed contract and future registration workflow.
- [x] `AGENTS.md`, `_bmad/custom/project-rule-enforcement.md` -- require registry inspection and canonical runner use for production Medusa backend seeds.

**Acceptance Criteria:**

- Given `--dry-run categories`, when the runner executes, then it renders only the compiled category artifact and launches no SSH/container seed command.
- Given an unknown seed, when the runner executes, then it fails before a container is started.
- Given a registered seed and a valid current migration image, when the runner executes, then it runs only its mapped `.js` artifact via Medusa exec with no image build or pull.
- Given a missing current image or artifact, when the runner executes, then it fails clearly and does not build or run a seed.

## Spec Change Log

## Design Notes

The runner belongs beside the existing local Application deployment entry point because it must reuse that entry point's strict host verification, PEM selection, ControlMaster, and protected environment parsing. It should send a fixed remote script over the existing connection; source runtime variables remain remote-only.

## Verification

**Commands:**

- `bash -n scripts/deploy/run-backend-seed.sh` -- expected: syntax success.
- `./scripts/deploy/run-backend-seed.sh --dry-run categories` -- expected: safe command rendering only (no Medusa/container seed execution).
- `./scripts/deploy/run-backend-seed.sh --dry-run unknown` -- expected: non-zero allow-list rejection before SSH execution.
- `git diff --check` -- expected: no whitespace errors.
