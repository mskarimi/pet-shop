# Backend documentation standards

**Canonical** — This document governs permanent documentation under `apps/backend/docs`. The maintainer of the behavior or standard described by a document owns its accuracy; reviewers own checking that the canonical source and its links change with the implementation.

## Where new documentation belongs

| Content type | Folder |
| --- | --- |
| System-wide design, boundaries, and dependency direction | `architecture/` |
| Coding, review, security, testing, or task standards | `engineering/` |
| Reusable custom-module implementation | `modules/` |
| HTTP/API contracts, validation, authentication, and OpenAPI | `api/` |
| Workflow orchestration, compensation, retries, and idempotency | `workflows/` |
| Business behavior and state transitions | `domains/` |
| Database, schema evolution, migrations, seeds, and integrity | `data/` |
| Runtime, environment, deployment, maintenance, and troubleshooting | `operations/` |
| Stable commands, paths, glossary entries, and checklists | `reference/` |

Create an `operations/` or `reference/` folder only when verified permanent content justifies it; do not create placeholders.

## Where should this new document go?

- Put a cross-domain design constraint in `architecture/`; put a cross-domain coding or review rule in `engineering/`.
- Put domain-specific guarantees, preconditions, state transitions, and failure behavior in `domains/`.
- Put implementation guidance reusable across domains in `modules/`, `workflows/`, or `api/` according to its boundary.
- Add a short checklist to the existing canonical topic document.
- Do not commit a temporary investigation unless its conclusions are verified and generalized into permanent guidance.

## When not to create a document

Extend an existing canonical document when it already owns the responsibility. Do not create a file for a small implementation detail, temporary task output, changelog-only material, a bug-specific workaround with no reusable value, or content that duplicates another rule. Prefer two to eight coherent documents per category; a single-document category is justified only when the topic is expected to grow materially.

## Naming and structure

Use lowercase kebab-case, stable topic-based names, and no more than two category levels below `docs`. Avoid ticket numbers, developer names, and prefixes such as `new-`, `final-`, `updated-`, or `v2-`. Do not use ambiguous names such as `notes.md` or `misc.md`. Split a document when it owns independent responsibilities; merge documents when maintaining both would create drift.

## Links

Use relative Markdown links and link to the canonical source instead of repeating its content. Update all repository and cross-project references after a move. Do not keep redirect stubs unless an unchangeable external consumer or tooling dependency requires the old path. Verify every relative link and search for removed paths after reorganization. Avoid circular navigation that gives neither document clear ownership.

## Content and status

Include purpose, scope, canonical rules, decision criteria, examples, anti-patterns, repository evidence, validation, and related documents where they help; do not force empty boilerplate sections.

Use these labels consistently:

- **Canonical:** required source of truth.
- **Common:** verified usual practice, not an absolute requirement.
- **Acceptable variation:** supported divergence with a stated reason.
- **Legacy:** historical behavior retained for context or compatibility.
- **Needs verification:** evidence is incomplete; do not guess or copy as fact.
- **Should not be copied:** retained evidence of an unsafe or obsolete pattern.
- **Deprecated:** no longer authoritative and must point to its replacement.

## Lifecycle

- Update a document with every relevant behavior or policy change.
- Merge documents when their ownership overlaps and unique content can be preserved in one canonical source.
- Split a document when independently owned topics make it hard to maintain or navigate.
- Deprecate only when readers need transition context; identify the replacement and remove duplicated detail.
- Archive only material with lasting historical or audit value. Remove obsolete, unreferenced content once its useful information is preserved.
- Do not retain duplicate deprecated documents indefinitely.

## Documentation definition of done

A documentation reorganization is complete only when:

- all existing documents have been inventoried and assigned one owner category;
- useful verified content and existing status labels are preserved;
- one canonical source remains per rule and no unrelated or empty placeholder file remains;
- every document is reachable from the index or a linked canonical document;
- moved paths and cross-project references are updated, with no live reference to a removed path;
- category depth and folder granularity remain justified;
- relative links resolve and `AGENTS.md` references are valid;
- `git diff --check` passes; and
- no production source code changed.
