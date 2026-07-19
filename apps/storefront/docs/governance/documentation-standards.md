# Documentation standards

This document governs durable guidance under `apps/storefront/docs`; the [index](../README.md) owns navigation and `apps/storefront/AGENTS.md` contains only rules required on every task.

## Placement

| Topic | Folder |
| --- | --- |
| Design/boundaries; source layout | `architecture/`; `structure/` |
| Coding/review; reusable composition | `engineering/`; `patterns/` |
| API/services/cache | `data/` |
| Next.js/runtime/config | `platform/` |
| Components/forms/RTL/accessibility | `ui/` |
| State; formatting; testing/security/performance | `state/`; `formatting/`; `quality/` |

Create `reference/` or `domains/` only for substantial reusable content. Small component, route, bug, task-history, or temporary investigation details belong in code or an existing canonical guide.

## Writing rules

- **Mandatory:** all created or updated Markdown is compact, information-dense, and optimized for low token use while preserving actionable technical information. Do not create or update Markdown without following these rules.
- One topic and one canonical source per rule; other documents use one enforceable summary plus a relative link.
- Put the actionable summary first. Prefer short direct sentences, compact bullets, tables, key/value lines, and procedural checklists when they use fewer tokens; use minimal heading depth.
- Do not repeat context, stack descriptions, or definitions; narrate documentation generation/task history; add speculative recommendations; retain empty introductions/conclusions/sections; or include generic “best practice” unrelated to this repository. Include examples only when needed to remove ambiguity.
- Document non-obvious contracts, constraints, architecture decisions, business rules, commands, APIs, dependencies, edge cases, security, operations, and compatibility. Do not document obvious source-readable implementation details.
- Keep code samples minimal and repository-specific; link to verified code when clearer.
- Use lowercase kebab-case filenames and shallow topic folders. No ticket/person/version suffixes or vague `notes`, `misc`, `new`, or `final` names.
- Preserve `Canonical`, `Common`, `Acceptable variation`, `Legacy`, `Needs verification`, `Should not be copied`, and `Deprecated`. Never convert uncertainty into a rule.
- Use relative links. After moves/removals, update every reference, verify links, and avoid circular discovery chains.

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

Do not force empty template sections. Merge overlapping ownership; split only independently maintained concerns. Reference the canonical path instead of duplicating content (for example, `See: docs/data/api-services.md`). When updating, replace obsolete content and remove duplication; preserve unique rules, warnings, commands, paths, and **Needs verification** items canonically.

Core principle: minimum tokens, maximum actionable information. Token reduction never removes architecture constraints, business rules, API contracts, security requirements, important edge cases, commands, operations, compatibility constraints, or non-obvious decisions.

## Validate

- Every document is reachable from the index and every `AGENTS.md` link resolves.
- Removed paths have no references; relative Markdown links resolve.
- Critical OpenAPI, React Query, server/client, i18next/RTL, money, accessibility, and responsive rules remain discoverable.
- `git diff --check` passes and no production/config/dependency file changed.
