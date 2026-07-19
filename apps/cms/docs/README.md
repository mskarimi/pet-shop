# CMS Docs

Read [../AGENTS.md](../AGENTS.md) first. Verify docs against schemas, config, and callers; code is canonical for obvious implementation.

## Map

- [Architecture](architecture/overview.md) — boundaries, layout, config; update for structure/config/extension changes.
- [Content model](content-model/README.md) — types, components, relations, publishing; update for schema contracts.
- [API](api/README.md) — REST contract and custom behavior; update for routes/controllers/services or consumers.
- [Auth and permissions](auth-permissions/README.md) — public access and security; update for roles, policies, or sensitive routes.
- [Media](media/README.md) — storage and URLs; update for provider, upload, or consumer changes.
- [Database](database/README.md) — engines, schema safety, seeds; update for database/migration/bootstrap changes.
- [Operations](operations/README.md) — commands and environment; update for scripts, deploy, or runtime changes.
- [Documentation standards](governance/documentation-standards.md) — placement and compression rules; follow before Markdown work.

## Rules

- One canonical source per topic; reference backend/storefront docs instead of copying them.
- Update docs only for contract, architecture, security, data, operation, or maintenance-critical changes.
- Minimum tokens, maximum actionable information.
