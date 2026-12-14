# Database and Seed Safety

## Database

- Config: `config/database.ts`; default client is SQLite at `.tmp/data.db`.
- Supported clients: SQLite, PostgreSQL, MySQL. PostgreSQL accepts `DATABASE_URL` and optional schema; MySQL/PostgreSQL use host/port/name/user/password settings and optional SSL.
- `database/migrations/` has no project migration files. Do not assume schema edits are safe on existing data or that Strapi will transform data losslessly.

## Change process

1. Identify affected schemas, relations, existing records, media, and consumers.
2. Define forward/backfill/rollback handling before destructive or required-field changes.
3. Test on a safe database copy; protect production backups and never edit data blindly.
4. Add and document a project migration when data transformation is required.

## Site CMS rollout

The Home Page, FAQ, Shipping Page, Return Page, and `sections.*` schemas are additive. The local workspace has no configured CMS database file and the disposable example seed contains none of these types. Before production deployment, audit a safe copy to confirm their target tables/records are absent; otherwise backfill `faq.question`, `faq.answer`, and legacy unused `sections.hero.title` before enforcing their requiredness.

Deploy only against a backed-up/safe copy first, then verify schema synchronization creates the new tables and relations. Create and publish the three page records and FAQs after deployment; test that an unpublished FAQ linked to published Home is absent from the public Home response. Rollback is application/schema rollback plus restoring the pre-rollout backup if schema reversal is needed—do not delete editorial records. A future required-field or relation change requires a fresh safe-copy audit, approved backfill, and tested rollback plan.

## Blog schema rollout

The blog contract makes article `title`, `description`, `slug`, `category`, and `blocks`, plus category `name`/`slug`, required. Before deploying schema changes, query a safe copy for null/empty values and duplicate UIDs, backfill approved values, and verify draft and published records separately. Backup before rollout; rollback is restoring the prior schema/database backup, not deleting editorial records. New optional SEO/image/featured fields require no backfill.

`database/migrations/20260727000000-backfill-article-view-count.js` adds/backfills `article.viewCount` to `0` before production enforcement. Test it on a safe copy and retain a backup for rollback. The view endpoint uses one Knex `increment` filtered by `document_id` and `published_at`; retain this atomicity for PostgreSQL/SQLite/MySQL and do not replace it with read-modify-write.

## Example seed

- Command: `pnpm --filter cms seed:example`.
- Imports `data/data.json` and `data/uploads/`, creates public Article/Category/Global/About read permissions, and records `setup.initHasRun` in Strapi's store before import. It does not expose author routes.
- It is intentionally one-time; after success or failure it will not rerun unless the database/store state is cleared. Clearing a database is destructive—use only an approved disposable environment.

Update for engines, migration scripts/process, bootstrap, seed semantics, or destructive-change safeguards.
