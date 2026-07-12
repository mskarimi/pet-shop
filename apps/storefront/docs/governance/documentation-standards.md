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

- One topic and one canonical source per rule; other documents use one enforceable summary plus a relative link.
- Put the summary first. Use short paragraphs, tables for comparisons, and checklists for procedures.
- Do not duplicate stack descriptions or definitions, narrate documentation generation/task history, add speculative recommendations, retain empty sections, or include generic “best practice” unrelated to this repository.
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

Do not force empty template sections. Merge overlapping ownership; split only independently maintained concerns. Remove superseded content only after unique rules, warnings, commands, paths, and **Needs verification** items are preserved canonically.

## Validate

- Every document is reachable from the index and every `AGENTS.md` link resolves.
- Removed paths have no references; relative Markdown links resolve.
- Critical OpenAPI, React Query, server/client, i18next/RTL, money, accessibility, and responsive rules remain discoverable.
- `git diff --check` passes and no production/config/dependency file changed.
