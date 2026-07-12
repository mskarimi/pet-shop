# Documentation standards

## Purpose and scope

This document governs durable Markdown guidance under `apps/storefront/docs`. The [documentation index](../README.md) is the canonical navigation entry point. `apps/storefront/AGENTS.md` stays concise and contains only rules that must be enforced on every task.

## Where new documentation belongs

| Content type | Folder |
| --- | --- |
| Frontend system design | `architecture/` |
| Source tree and file placement | `structure/` |
| Coding and review standards | `engineering/` |
| Reusable implementation pattern | `patterns/` |
| API, React Query, services | `data/` |
| Next.js, routing, caching, environment | `platform/` |
| Components, styling, forms, RTL, accessibility | `ui/` |
| Local, form, URL, or provider state | `state/` |
| Money, date, number formatting | `formatting/` |
| Testing, performance, security, debugging | `quality/` |
| Stable commands and paths | `reference/` |
| Large reusable business flow | `domains/` |

Create `reference/` or `domains/` only when substantial current content justifies them. A domain document must describe a reusable cross-cutting flow or state transition, not one route or page.

Decision rules:

- Cross-cutting system and dependency rules belong in `architecture/`.
- Reusable coding rules belong in `engineering/`; reusable composition forms belong in `patterns/`.
- Transport, cache, service, and backend integration belong in `data/`.
- Browser and framework behavior belong in `platform/`.
- Visual and component behavior belong in `ui/`.
- A temporary investigation is not committed unless its result is generalized into a canonical topic.
- A single-component detail belongs in code or an existing component document, not a new Markdown file.
- A route-specific note is added only when it represents a reusable domain flow.

## When not to create a new document

Extend an existing canonical document when it owns the topic. Do not create a file for a small component, a task result, a temporary workaround, duplicate guidance, a few lines that fit an existing section, or an implementation detail without reusable architectural value. Do not create empty placeholders or one document per page, route, component, ticket, or incident.

## Naming rules

Use lowercase kebab-case, stable topic-based filenames. Do not use ticket numbers, developer names, route names without a substantial domain-flow reason, version suffixes without an explicit versioning strategy, or vague names such as `notes.md`, `misc.md`, `new.md`, or `final.md`.

## Link rules

- Use relative Markdown links and link to the canonical source.
- Do not copy large sections between documents; summarize a boundary and link to its owner.
- Update every inbound and outbound link when moving a file, including root and backend references.
- Remove references to retired paths unless an external consumer requires an explicit deprecated stub.
- Keep navigation directed through the index and related documents; avoid circular chains that are the only way to discover a topic.
- Verify links after every documentation migration.

## Content rules

When useful, state purpose, scope, canonical rules, decision criteria, examples, anti-patterns, inspected repository evidence, validation expectations, and related documents. Do not force every heading into every document. Preserve the labels `Canonical`, `Common`, `Acceptable variation`, `Legacy`, `Needs verification`, `Should not be copied`, and `Deprecated` exactly when classifying repository guidance.

Architecture documents describe responsibilities, layers, dependency direction, sources of truth, and boundaries; they are not implementation tutorials. Reference documents contain stable quick-use facts, not detailed policy. Unverified behavior must be labeled `Needs verification` rather than inferred.

## Lifecycle rules

- **Update** a document when its owned behavior or verified evidence changes.
- **Merge** documents when they own the same responsibility and would otherwise drift; preserve unique verified content and keep one canonical destination.
- **Split** only when independently maintained concerns make a focused document difficult to own or navigate.
- **Deprecate** when consumers cannot yet move from an old path or policy. A `Deprecated` stub must link to its replacement and must not retain the full duplicate policy indefinitely.
- **Archive** only when historical material has continuing value and a repository archive convention exists.
- **Remove** superseded, empty, or no-longer-useful documentation after updating all known references. Do not remove unique verified guidance.

## Documentation reorganization definition of done

- [ ] All existing frontend documents were inventoried and assigned one clear category.
- [ ] All useful verified content is preserved and every topic has one canonical source.
- [ ] Duplicate guidance is removed or reduced to a concise link.
- [ ] Contradictions are classified instead of guessed away.
- [ ] The canonical index is complete and every document is reachable.
- [ ] All moved paths and cross-project references are updated.
- [ ] `apps/storefront/AGENTS.md` remains concise and all its links resolve.
- [ ] No orphan documents, empty directories, empty Markdown files, or speculative placeholders remain.
- [ ] Nesting stays shallow and active links do not target removed files.
- [ ] OpenAPI, React Query, server/client, RTL/i18n, and money rules remain discoverable.
- [ ] Structural, link, content, and repository validation succeeds or exact limitations are reported.
- [ ] No production source, test, configuration, or dependency file changed.
