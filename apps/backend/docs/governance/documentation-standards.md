# Backend documentation standards

This document governs durable guidance under `apps/backend/docs`; the [index](../README.md) owns navigation and `apps/backend/AGENTS.md` contains only rules required on every backend task.

## Placement

| Topic | Folder |
| --- | --- |
| Boundaries/dependencies | `architecture/` |
| Coding/review/testing | `engineering/` |
| Custom modules; APIs/contracts | `modules/`; `api/` |
| Orchestration; business flows | `workflows/`; `domains/` |
| Models/migrations/seeds | `data/` |
| Verified operations/reference material | `operations/`; `reference/` only when justified |

Temporary investigations, ticket history, one-off workarounds, and small implementation details are not permanent guides unless generalized into an existing canonical topic.

## Writing rules

- **Mandatory:** all created or updated Markdown is compact, information-dense, and optimized for low token use while preserving actionable technical information. Do not create or update Markdown without following these rules.
- One topic and one canonical source per rule; other documents use one enforceable summary plus a relative link.
- Put the actionable summary first. Prefer short direct sentences, compact bullets, tables, key/value lines, and procedural checklists when they use fewer tokens; use minimal heading depth.
- Do not repeat context, stack descriptions, or definitions; narrate task history; add speculative or generic “best practice”; retain empty introductions/conclusions/sections; or copy large code examples. Include examples only when needed to remove ambiguity.
- Document non-obvious contracts, constraints, architecture decisions, business rules, commands, APIs, dependencies, edge cases, security, operations, and compatibility. Do not document obvious source-readable implementation details.
- Use lowercase kebab-case, stable topic names, shallow folders, and relative links. Avoid ticket/person/version prefixes and vague names.
- Preserve status labels: `Canonical`, `Common`, `Acceptable variation`, `Legacy`, `Needs verification`, `Should not be copied`, `Deprecated`. Do not guess.
- Merge overlapping ownership; split only independently maintained concerns. Reference the canonical path instead of duplicating content (for example, `See: docs/api/swagger-openapi.md`). When updating, replace obsolete content and remove duplication; preserve unique rules, warnings, commands, paths, invariants, and unresolved contradictions.

Core principle: minimum tokens, maximum actionable information. Token reduction never removes architecture constraints, business rules, API contracts, security requirements, important edge cases, commands, operations, compatibility constraints, or non-obvious decisions.

Preferred shape when useful:

```md
# Title
One-paragraph purpose.
## Rules
## Decision guide
## Procedure
## Avoid
## Validate
## Related
```

Do not force empty template sections. Link to the canonical Swagger, module, workflow, money, flow, or testing guide instead of repeating its policy.

## Validate

- Every canonical document is index-reachable; all `AGENTS.md` and relative links resolve.
- Removed paths have no references and no orphan/placeholder document remains.
- API/Swagger synchronization, modules, workflows/compensation/idempotency, migrations, auth/ownership, money, and domain safeguards remain discoverable.
- `git diff --check` passes and no production/config/dependency file changed.
