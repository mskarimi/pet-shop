# CMS Documentation Standards

This governs `apps/cms/docs`; [index](../README.md) owns navigation and `../AGENTS.md` owns always-on rules.

## Placement

| Topic | Canonical folder |
| --- | --- |
| Boundaries, config, real cross-app contracts | `architecture/` |
| Types, components, relations, publishing | `content-model/` |
| REST/custom controllers/services | `api/` |
| Roles, permissions, policies | `auth-permissions/` |
| Upload storage/URLs | `media/` |
| Engines, migration safety, seeds | `database/` |
| Commands, environment, deployment | `operations/` |

Create a decision record only for durable, non-obvious choices. Do not create a folder for absent features, ticket history, source-file summaries, or generic Strapi guidance.

## Compression

**Mandatory: minimum tokens, maximum actionable information.** Every created or updated CMS Markdown file must:

- use short direct sentences, shallow headings, compact bullets/tables;
- keep one source of truth and link instead of copying;
- include only contracts, invariants, risks, commands, edge cases, or non-obvious decisions;
- omit filler, repeated context, large code copies, obvious source-readable behavior, and empty template sections;
- replace obsolete text and merge duplicates rather than appending.

Never compress away architecture constraints, content/API contracts, security rules, migration/data safety, operations, integrations, or important edge cases. Use lowercase kebab-case names and relative links. Mark uncertainty **Needs verification**; do not guess.

## Validate

- Index-reachable canonical docs and resolving relative links.
- No duplicate CMS guidance or copied backend/storefront rules.
- `git diff --check`; no unintended code/config/dependency changes.
