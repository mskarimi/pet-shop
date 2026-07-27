# CMS agent guide

Read the root [agent guide](../../AGENTS.md), then the task-relevant CMS [docs index](docs/README.md).

## Rules

- Inspect the affected schema, route/controller/service, config, seed, and caller before changing behavior. Preserve Strapi boundaries: schemas in `src/api` or `src/components`; custom behavior uses the existing Strapi extension points.
- Reuse installed packages and existing patterns. Do not add dependencies or restructure unrelated CMS code without explicit approval.
- Treat content schemas, UIDs, relations, draft/publish state, REST shape, public permissions, media URLs, and seed data as compatibility contracts. Confirm consumers before breaking them.
- Least privilege: do not expose routes, media, tokens, or secrets accidentally. Inspect Users & Permissions settings and seed behavior when access changes.
- Schema/data changes require a safe database plan. Never assume a disposable database; preserve production data and test migrations/seeds against a safe copy.
- Blog contract: reuse `article`, `category`, `author`, `shared.seo`, and Markdown dynamic blocks. Do not expose `author.email`, raw HTML, drafts, or public write/author endpoints; article URLs use the article UID and do not include category.
- Blog schema requiredness must be preceded by an existing-record audit/backfill/rollback plan. Public consumers use narrow published Article/Category queries and explicit population, never `populate=*`.
- Update canonical docs for non-trivial changes to schemas/relations, APIs, permissions/policies, plugins/media, database/migrations, bootstrap/seeds, operations, or external contracts. Skip docs for behavior-neutral refactors.
- Before Markdown work, find its canonical topic and follow [documentation standards](docs/governance/documentation-standards.md). One source of truth; do not duplicate backend/storefront docs.
- **Compression is mandatory:** minimum tokens, maximum actionable information. Keep every created or updated CMS Markdown file compact; retain contracts, security, operations, migration risks, integrations, and non-obvious decisions.

## Validate

Run the narrowest applicable CMS command from [operations](docs/operations/README.md), then `git diff --check`. Report checks that cannot run.
