---
title: 'Strapi public blog permission reconciliation'
type: 'bugfix'
created: '2026-08-09'
status: 'done'
review_loop_iteration: 0
baseline_commit: '5339adf9344e32e766ba15f0855f2dbc8fb3290f'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/cms/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Strapi's anonymous Public role currently rejects the Storefront's read-only Article and Category Content API requests with HTTP 403, preventing production blog delivery.

**Approach:** Add a small, idempotent Strapi bootstrap reconciler that preserves the existing Public role and its unrelated permissions while enabling exactly the four approved Article/Category read actions. Run it through the existing CMS deployment path, then validate anonymous read access and public write denial without using an API token or sample data.

## Boundaries & Constraints

**Always:** Use installed Strapi 5.46.1 APIs and the official application bootstrap hook; reconcile serially; preserve Strapi draft/publish behavior; retain all unrelated existing role permissions; keep deployment component-scoped and low-concurrency; document the production reconciliation; keep local `.env.*` immutable; and preserve all Infrastructure, UFW, Nginx/TLS, Redis, Git-remote, and protected-runtime policies.

**Ask First:** A missing Public role; a request to grant another action, content type, upload capability, API token, or to alter existing unrelated public permissions; or any production state that cannot be reconciled using the supported Strapi API.

**Never:** Run the example/sample seed; create/recreate the Public role; use raw SQL; use a privileged `STRAPI_API_TOKEN`; grant Article/Category create, update, delete, publish, unpublish, upload, admin, authenticated-user, Author, or unrelated content-type access; expose drafts; perform destructive HTTP mutation tests; redeploy Infrastructure; or patch the VPS checkout directly.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| First reconciliation | Public role lacks one or more approved actions | Create only the missing `find` / `findOne` permissions for `api::article.article` and `api::category.category` | Fail before startup if the Public role cannot be resolved |
| Reconciliation rerun | All four approved permissions already exist | Reuse all four records; create no role or duplicate permission | Report/verify no-op reconciliation |
| Existing legacy permissions | Public role has unrelated permissions | Leave them unchanged | Do not use full-role replacement APIs |
| Anonymous content request | Published Article/Category collection endpoint | `/api/articles` and `/api/categories` return HTTP 200 without an API token | Preserve normal Strapi published-content filtering |
| Public write safety | Public role permission inventory | Article/Category write actions remain absent | Inspect permission state; do not mutate production records |

</frozen-after-approval>

## Code Map

- `apps/cms/src/index.ts` -- official Strapi bootstrap extension point, currently empty.
- `apps/cms/src/bootstrap/` -- new scoped reconciliation helper, loaded by application bootstrap.
- `apps/cms/package.json` -- CMS build/runtime metadata; no seed command may become part of deployment.
- `apps/cms/scripts/seed.js` -- evidence for exact action identifiers only; broad sample seed is explicitly out of scope.
- `apps/cms/src/api/article/content-types/article/schema.json` -- Article UID and `draftAndPublish` semantics.
- `apps/cms/src/api/category/content-types/category/schema.json` -- Category UID.
- `docker/scripts/migrate-cms.sh` and `scripts/deploy/application/remote-deploy.sh` -- existing sequential CMS reconciliation path.
- `apps/storefront/src/lib/strapi/client.ts` -- server-only anonymous Blog Content API caller; optional token remains unused for this path.
- `apps/cms/docs/auth-permissions/README.md` and `apps/cms/docs/operations/README.md` -- canonical least-privilege and operational documentation.

## Tasks & Acceptance

**Execution:**
- [x] `apps/cms/src/bootstrap/reconcile-public-blog-permissions.ts` and `apps/cms/src/index.ts` -- add a serial, create-if-missing Public-role reconciler for only the four approved action IDs, using the installed users-permissions plugin/service and Strapi Query Engine; preserve every existing role and unrelated permission.
- [x] `apps/cms/docs/auth-permissions/README.md` and `apps/cms/docs/operations/README.md` -- document that production bootstrap, not the example seed, reconciles exactly the four anonymous blog reads and preserves draft/publish/write restrictions.
- [x] CMS/deployment verification -- validate the built CMS configuration, then commit/push the reusable source change and deploy it through `./scripts/deploy/application.sh cms` twice, with anonymous read and safe permission-state checks.

**Acceptance Criteria:**
- Given the existing Public role, when CMS bootstraps, then it enables only `api::article.article.find`, `api::article.article.findOne`, `api::category.category.find`, and `api::category.category.findOne` when absent.
- Given a rerun, when those records exist, then it creates no duplicate role or permission record and preserves unrelated existing permissions.
- Given anonymous requests, when `/api/articles` and `/api/categories` are requested without `STRAPI_API_TOKEN`, then both return HTTP 200 while published-content semantics remain in force.
- Given the resulting permission inventory, when Article/Category write and unrelated sensitive actions are inspected, then they remain disabled/not newly granted.
- Given deployment, when CMS-only reconciliation runs twice, then Infrastructure is not redeployed, UFW remains unchanged, and all local `.env.*` files remain unchanged.

## Spec Change Log

## Design Notes

The installed users-permissions role service's full-role update path calculates permissions to delete, so it is not safe for this repair: it could remove unrelated legacy Public-role permissions. The reconciler will read the Public-role permission inventory through the plugin service and perform a sequential supported Query Engine create only for an absent approved action. This is deliberately narrower than the existing example seed, which also imports sample content and grants Global/About reads.

## Verification

**Commands:**
- `pnpm --filter cms build` -- expected: CMS builds with the bootstrap reconciler.
- `git diff --check` -- expected: no whitespace errors.
- `./scripts/deploy/application.sh cms` twice -- expected: sequential CMS-only reconciliation, existing checkout/remote preserved, and no duplicate permission records.

**Manual checks (if no CLI):**
- Inspect the Public-role permission inventory and anonymous production endpoints sequentially: `/api/articles` and `/api/categories` return 200 without a token; public Article/Category create, update, and delete actions remain absent. Use a representative published `findOne` only if such a record already exists; never create sample content for validation.

## Suggested Review Order

**Runtime permission boundary**

- Bootstrap owns the production reconciliation before Strapi listens.
  [`index.ts:20`](../../apps/cms/src/index.ts#L20)

- Create only absent approved actions; never replace the Public role.
  [`reconcile-public-blog-permissions.ts:6`](../../apps/cms/src/bootstrap/reconcile-public-blog-permissions.ts#L6)

**Operational and security contract**

- Records exact Public-role scope and draft/publish limits.
  [`README.md:5`](../../apps/cms/docs/auth-permissions/README.md#L5)

- Documents startup reconciliation in the production verification path.
  [`README.md:39`](../../apps/cms/docs/operations/README.md#L39)

- Keeps the CMS architecture map aligned with the active bootstrap.
  [`overview.md:17`](../../apps/cms/docs/architecture/overview.md#L17)
