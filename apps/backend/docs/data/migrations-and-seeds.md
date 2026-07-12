# Migrations and seeds

**Canonical** for locating backend data-change guidance. Detailed module structure and verified implementation examples live in the [custom module guide](../modules/overview.md).

- Models and module-local migrations must agree on tables, fields, constraints, indexes, timestamps, relationships, and deletion behavior.
- Add a new forward migration for schema changes; never rewrite applied migration history. Preserve known historical inconsistencies as **Legacy** rather than copying them.
- Apply migrations with `pnpm --filter @petshop/backend migration`. **Needs verification:** no migration-generation command is established as a repository convention.
- Validate fresh-database and prior-version upgrade paths where the change is material. Do not assume multiple service calls or cross-module effects share a transaction.
- Module-owned reference data may use an idempotent Medusa Exec seed with a documented package script. General commerce data uses `pnpm --filter @petshop/backend seed`; location data uses `pnpm --filter @petshop/backend seed:locations`.
- Seeds must use stable identifiers, update mutable existing data deliberately, create dependencies in order, and handle duplicates/retries safely.
- **Needs verification:** production safety, environment guards, transaction behavior, and interrupted-run recovery must be established per seed before production use.

Cross-module persistence must not use direct ORM relations. The repository has no implemented project module link; first use of Medusa links and their migration/cascade behavior remains **Needs verification**.
