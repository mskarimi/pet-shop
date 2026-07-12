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

- One topic and one canonical source per rule; other documents use one enforceable summary plus a relative link.
- Put the summary first. Prefer short paragraphs, comparison tables, and procedural checklists.
- Do not repeat stack descriptions/definitions, narrate task history, add speculative or generic “best practice,” retain empty sections, or copy large code examples.
- Use lowercase kebab-case, stable topic names, shallow folders, and relative links. Avoid ticket/person/version prefixes and vague names.
- Preserve status labels: `Canonical`, `Common`, `Acceptable variation`, `Legacy`, `Needs verification`, `Should not be copied`, `Deprecated`. Do not guess.
- Merge overlapping ownership; split only independently maintained concerns. Remove superseded content only after unique rules, warnings, commands, paths, invariants, and unresolved contradictions are preserved.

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
