---
title: 'Medusa Product Category Reconciliation'
type: 'refactor'
created: '2026-08-11'
status: 'done'
baseline_commit: 'b4f1131578cfecfb51f933476b1f9c5dd36a566e'
review_loop_iteration: 0
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/backend/AGENTS.md'
  - '{project-root}/apps/backend/docs/data/migrations-and-seeds.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/docs/deployment/docker.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The canonical product-category seed currently upserts all seeded categories on every run. It can overwrite administrator-controlled status and hierarchy, so it cannot safely repair only taxonomy categories that are absent from Medusa.

**Approach:** Retain one canonical taxonomy and refactor its category-only Medusa seed into a read/plan/apply reconciler keyed by unique handles. It must create genuinely missing categories in parent-first order, report existing status or hierarchy differences, preserve unmanaged categories and product relations, and offer a no-write dry run.

## Boundaries & Constraints

**Always:** Use Medusa v2 Product Module services only; prove taxonomy handles are unique; page through every non-deleted category (the Medusa list API defaults to 15); use returned/existing IDs only to resolve parents; classify existing categories by the actual model fields; re-read the parent and conflicting handle before each create; keep initial-data seed on the same reconciler; add focused regression coverage and perform a read-only production preview only through the registered category seed/operator workflow if its interface can carry dry-run mode.

**Ask First:** Applying the reconciler in production; registering or changing a production operator command beyond the established runner; changing an existing category's status, visibility, parent, name, rank, internal flag, lifecycle, or any Product-to-Category assignment.

**Never:** Duplicate the taxonomy, execute the aggregate/sample seed, use direct SQL, custom soft-delete/restore or `deleted_at` manipulation, delete/recreate/re-parent existing categories, infer product membership, alter products, or mutate production in this task.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Empty taxonomy state | No expected handles exist | Create every canonical node, parent before child | Propagate a real Medusa create failure; later run resumes missing nodes |
| Existing expected handle | Active, inactive, or internal category | Keep its ID and fields; report status conflicts where actual fields disagree | Never create a duplicate |
| Wrong hierarchy | Expected handle resolves to different parent | Report hierarchy conflict; no update or duplicate | Continue other safe missing nodes |
| Extra handle | Admin category not in taxonomy | Report unmanaged; no mutation | N/A |
| Dry run | Default category command invocation | Compute status/hierarchy/creation plan; zero writes | Print would-create only, with no modify/delete/product operations |
| Create race | Handle appears after planning and before create | Re-read known unique-handle conflict and reuse resolved category | Rethrow unrelated errors |

</frozen-after-approval>

## Code Map

- `apps/backend/src/migration-scripts/product-category-seed.ts` -- current sole taxonomy source, Medusa Product Module caller, and initial-seed export; refactor to paginated planning/apply reconciliation.
- `apps/backend/src/migration-scripts/initial-data-seed.ts` -- invokes the shared category entry point after unrelated bootstrap; must retain same shared reconciler.
- `apps/backend/package.json` -- existing `seed:categories` operational convention; expose explicit dry-run/apply scripts only if necessary without involving unrelated seeds.
- `scripts/deploy/run-backend-seed.sh` -- registered category production runner; inspect whether a safe argument/environment bridge is needed for a future read-only remote preview, without running it.
- `apps/backend/src/migration-scripts/__tests__/product-category-seed.unit.spec.ts` -- focused in-memory service tests for reconciliation behavior and races.
- Medusa 2.16 Product Category model -- actual fields: `handle`, `parent_category`, `is_active`, `is_internal`, rank; there is no category publication field, so “unpublished” reporting must accurately state unsupported rather than invent state.

## Tasks & Acceptance

**Execution:**

- [x] `apps/backend/src/migration-scripts/product-category-seed.ts` -- extract the canonical hierarchy/flattened taxonomy from reconciliation mechanics; validate unique handles and build a read-only plan that classifies missing, active existing, inactive, internal/status conflicts, hierarchy conflicts, and extras.
- [x] `apps/backend/src/migration-scripts/product-category-seed.ts` -- implement parent-first, missing-only apply using Product Module list/create calls, a per-write latest parent/handle lookup, unique-handle race recovery, deterministic output, and dry-run default with an explicit apply switch.
- [x] `apps/backend/src/migration-scripts/initial-data-seed.ts` and `apps/backend/package.json` -- use the shared apply entry point for ordinary initial seed and provide a category-only local dry-run/apply convention; leave all other seed paths untouched.
- [x] `scripts/deploy/run-backend-seed.sh` and relevant canonical deployment documentation only if required -- inspected; no change is permitted or needed for the backend-only implementation, and the registered runner cannot yet carry an internal seed dry-run signal for a remote preview.
- [x] `apps/backend/src/migration-scripts/__tests__/product-category-seed.unit.spec.ts` -- add mocked service regression cases: empty, all-existing, one missing, parent/child variants, inactive/internal, extras, wrong parent, dry-run, second run, partial failure, and unique-handle race.

**Acceptance Criteria:**

- Given any existing category with a canonical handle, when reconciliation runs, then it retains the original record ID and makes no write to it, including if inactive, internal, or wrongly parented.
- Given a canonical parent and child are absent, when apply runs, then the parent is created before the child and the child references the created parent ID.
- Given dry run, when the category-only command runs, then it lists accurate counts and explicit no-modify/no-delete/no-product guarantees with zero creation calls.
- Given an interrupted run or a unique-handle race, when reconciliation reruns, then it creates only still-missing handles and does not suppress unrelated service errors.

## Spec Change Log

## Design Notes

Medusa 2.16’s ProductCategory model has `is_active` and `is_internal`, but no publication/status field. The reconciliation report will explicitly say publication is not a category-model concept in this installed version; `is_internal` is treated as a non-active public-state conflict rather than a reason to recreate. This preserves the requested distinction without creating a shadow lifecycle.

## Verification

**Commands:**

- `pnpm --filter @petshop/backend test:unit -- product-category-seed` -- expected: all focused reconciliation cases pass.
- `pnpm --filter @petshop/backend test:unit` -- expected: backend unit suite passes.
- `pnpm --filter @petshop/backend build` -- expected: Medusa backend build succeeds.
- `git diff --check` -- expected: no whitespace errors.
- `git grep -nE '(DATABASE_URL|REDIS_URL|MINIO.*SECRET|API.*KEY)' -- ':!*.lock'` -- expected: no newly introduced literal secrets in the diff (inspect only changed lines).

## Suggested Review Order

**Reconciliation safety**

- Establishes one canonical, validated handle-based taxonomy and complete Medusa snapshot.
  [`product-category-seed.ts:97`](../../apps/backend/src/migration-scripts/product-category-seed.ts#L97)

- Classifies missing, status, hierarchy, and unmanaged records without writing existing categories.
  [`product-category-seed.ts:120`](../../apps/backend/src/migration-scripts/product-category-seed.ts#L120)

- Creates only planned handles after fresh parent and handle resolution; safely absorbs unique races.
  [`product-category-seed.ts:174`](../../apps/backend/src/migration-scripts/product-category-seed.ts#L174)

**Operational clarity**

- Emits actionable dry-run/apply diagnostics, explicitly declaring no unsupported publication lifecycle.
  [`product-category-seed.ts:158`](../../apps/backend/src/migration-scripts/product-category-seed.ts#L158)

- Preserves legacy category-seed apply behavior while adding an explicit dry-run command.
  [`package.json:25`](../../apps/backend/package.json#L25)

**Regression coverage**

- Exercises empty, missing, state conflicts, hierarchy, retries, dry run, and races in-memory.
  [`product-category-seed.unit.spec.ts:66`](../../apps/backend/src/migration-scripts/__tests__/product-category-seed.unit.spec.ts#L66)
