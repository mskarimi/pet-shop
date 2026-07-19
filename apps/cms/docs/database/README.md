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

## Example seed

- Command: `pnpm --filter cms seed:example`.
- Imports `data/data.json` and `data/uploads/`, creates public read permissions, and records `setup.initHasRun` in Strapi's store before import.
- It is intentionally one-time; after success or failure it will not rerun unless the database/store state is cleared. Clearing a database is destructive—use only an approved disposable environment.

Update for engines, migration scripts/process, bootstrap, seed semantics, or destructive-change safeguards.
