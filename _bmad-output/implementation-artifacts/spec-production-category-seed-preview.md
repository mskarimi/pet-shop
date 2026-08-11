---
title: 'Production Category Seed Preview'
type: 'feature'
created: '2026-08-11'
status: 'in-progress'
baseline_commit: '9a92c30b0caa29bdacb3b21126f9dc6fc0e9b0ea'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/backend/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/docs/deployment/application-vps.md'
  - '{project-root}/docs/deployment/docker.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The approved `categories` production runner executes the category seed in its normal apply mode, while its existing `--dry-run categories` form only renders the runner target locally. It cannot invoke the committed canonical reconciler's read-only mode in production.

**Approach:** Extend the allow-listed runner grammar so an explicit category dry-run starts the same one-off `backend-migration` command with only `CATEGORY_RECONCILIATION_DRY_RUN=true`. Preserve unflagged apply behavior and the legacy local render-only dry-run, add shell contract tests, then use the canonical remote dry-run to report live production category state and stop.

## Boundaries & Constraints

**Always:** Keep the registered `categories` and `locations` maps, strict SSH/runtime/lock/Compose controls, compiled artifact execution, no-build/no-pull behavior, and secret-safe output. Allow only fixed runner flags and fixed environment assignments. Confirm the Application checkout contains `9a92c30` plus the runner fix before preview, using the existing canonical SSH path. Treat reconciler output as the sole production comparison implementation.

**Ask First:** Any source/image update that requires deployment, any production apply, restart, migration, bootstrap, Infrastructure change, environment-file mutation, or a new registered seed.

**Never:** Forward arbitrary shell arguments, execute direct SQL or an ad-hoc container command, run aggregate/initial/demo/location seeds, alter categories/products, or print protected runtime values.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Existing apply | `categories` | Existing missing-only apply command remains unchanged | Propagate seed failure |
| Remote category preview | `categories --dry-run` | Start only compiled category seed with fixed dry-run environment | No category/product writes |
| Legacy render preview | `--dry-run categories` | Preserve current local render-only behavior | No SSH/container execution |
| Unsupported option/order | Any unallowlisted argument | Fail before SSH/container execution | Clear blocked usage |
| Non-category seed | `locations` with category preview flag | Preserve existing behavior; do not inject category environment | Fail closed if option is unsupported |
| Missing remote source | Application checkout lacks required commits | Do not run preview | Report normal update/deployment workflow is required |

</frozen-after-approval>

## Code Map

- `scripts/deploy/run-backend-seed.sh` -- canonical allow-listed local-to-Application runner; add fixed category dry-run environment propagation only.
- `scripts/deploy/tests/test-backend-seed-runner-contract.sh` -- shell-level argument/command construction tests that never connect to production.
- `docs/deployment/docker.md` -- canonical operator grammar; distinguish target rendering from remote category reconciliation preview.
- `apps/backend/src/migration-scripts/product-category-seed.ts` -- committed canonical dry-run receiver; no behavior redesign.

## Tasks & Acceptance

**Execution:**

- [ ] `scripts/deploy/run-backend-seed.sh` -- add an explicit, position-validated category preview syntax that sends only `CATEGORY_RECONCILIATION_DRY_RUN=true` to the existing one-off command; retain ordinary apply and legacy target rendering.
- [ ] `scripts/deploy/tests/test-backend-seed-runner-contract.sh` -- test default categories apply, category remote dry-run, unknown options, no unrelated artifact/environment, and unchanged locations behavior without network access.
- [ ] `docs/deployment/docker.md` -- document the exact allow-listed commands and their no-write/apply distinction.
- [ ] Canonical production runner -- verify the Application checkout revision read-only, then execute only the new category preview and capture the reconciler's complete report.

**Acceptance Criteria:**

- Given `categories`, when the runner is used without preview flags, then it invokes the existing compiled category artifact without the dry-run environment.
- Given the explicit category preview syntax, when the runner is used, then only the compiled category artifact runs with `CATEGORY_RECONCILIATION_DRY_RUN=true` and the reconciler reports zero writes.
- Given unknown or disallowed flag combinations, when parsed locally, then the runner fails before SSH or Docker work.
- Given production preview completes, when its report is returned, then exact missing/status/hierarchy/extra handles are reported with zero production mutations.

## Spec Change Log

## Verification

**Commands:**

- `bash scripts/deploy/application/tests/test-backend-seed-runner-contract.sh` -- expected: grammar and command construction assertions pass with no network use.
- `bash -n scripts/deploy/run-backend-seed.sh` -- expected: syntax success.
- `corepack pnpm --filter @petshop/backend test:unit -- product-category-seed` -- expected: reconciler regression suite passes.
- `corepack pnpm --filter @petshop/backend build` -- expected: backend build succeeds.
- `git diff --check` -- expected: no whitespace errors.
