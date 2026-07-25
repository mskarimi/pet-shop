# Project Rule Enforcement

This is a mandatory operating policy for every BMAD planning, implementation, story-authoring, and code-review run in this repository. Applicable `AGENTS.md` and `agent.md` instructions are enforceable technical constraints, not documentation to acknowledge after the fact.

## Project Rule Enforcement Gate

Before planning an implementation or editing code, configuration, schema, or a task artifact:

1. Resolve every affected project and directory from the task and proposed file list.
2. Discover instruction files at the repository root, affected project roots, and every ancestor/nearest affected directory. Search these names exactly: `AGENTS.md`, `agent.md`, `agents.md`, and `Agent.md`.
3. Read all files that apply to each affected file. Apply them in this precedence: task requirements; repository instructions; project instructions; ancestor-directory instructions; nearest-directory instructions; established project documentation and verified local patterns. If equal-precedence instructions conflict, stop and document the conflict before implementation.
4. Extract only task-relevant rules into an `## Active Implementation Constraints` checklist. Do not copy entire instruction files into a story or task artifact.
5. Inspect local implementations required by those rules before choosing an approach. Record the concrete files, services, hooks, modules, workflows, schemas, callers, tests, and documentation that establish the pattern.
6. Verify the proposed approach against every active constraint. Reject shortcuts that violate a rule even when they appear simpler.
7. Start implementation only after all prior steps are complete.

The checklist must remain active for the whole task. Before modifying each file, recompute its applicable scope from the task plus its repository, project, ancestor, and nearest instruction files. When work crosses into another project or a nested directory, reload and apply that scope before editing there.

## Active Implementation Constraints

Use this compact artifact section and tailor it to the task:

```md
## Active Implementation Constraints

- <instruction path>: <relevant rule and enforceable decision>
- <instruction path>: <required pattern and inspected local evidence>
- <instruction path>: <required validation or companion change>
```

Rules must be translated into decisions. For example, a storefront API task with a React Query rule requires inspecting the shared client/service, query-key factory, query options, hooks or mutations, invalidation, error handling, server prefetch, hydration, and a nearby feature. It must use that service/query architecture; direct component `fetch`, Axios calls, or `useEffect` data loading are prohibited when the rule requires React Query. Successful mutations must update or invalidate the correct cache, and server/client boundaries, loading, error, stale-state, i18next, RTL, and shared-component rules remain in force.

Likewise, static text requires the established translation mechanism; backend API changes require the verified OpenAPI/Swagger contract and consumer snapshot where applicable; schema changes require the repository's migration process; component rules require inspecting and reusing existing primitives; and monetary rules require preserving storage/API units until the established presentation boundary.

## Story and Implementation Requirements

Story-authoring workflows must distill the active constraints, pattern evidence, required companion changes, and validation commands into the generated story's developer guidance. Do not paste full instruction-file contents. Implementation workflows must treat those distilled constraints and the live instruction files as jointly authoritative, inspect current code rather than relying on the artifact alone, and record any unavoidable exception with its justification.

No implementation may bypass an applicable service layer, workflow, cache convention, i18n mechanism, authorization boundary, migration, generated specification, test, or validation command. Prefer a compliant design that satisfies the functional goal. If no compliant design can do so, halt for direction and document the exact conflict; never silently violate the rule.

## Project Rule Review Gate

Review functional correctness and rule compliance for every changed file. Confirm that:

- the file uses required libraries, architecture, naming, folder placement, and project patterns;
- no prohibited shortcut or parallel abstraction was introduced;
- required companion services, hooks, translations, migrations, API specifications, documentation, tests, cache invalidation, and validation are present;
- instruction scope was applied independently for backend, storefront, CMS, and nested files; and
- the implementation evidence supports every active constraint.

For a React Query requirement, specifically verify there is no unnecessary direct component API request; queries and mutations use the established service layer; query keys and options follow local conventions; mutations update or invalidate the correct cache; loading and error states follow the existing behavior; and server/client boundaries and hydration are correct.

## Completion Gate and Report

Do not mark a task complete until applicable instructions were read, relevant rules became active constraints, the implementation demonstrably follows them, required companion changes are complete, and validation plus code review confirms compliance. The final task artifact and report must contain:

```md
## Project Rule Compliance

- Instruction files reviewed:
  - <path>
- Rules relevant to this task:
  - <rule>
- How they were applied:
  - <implementation evidence>
- Validation performed:
  - <command and result>
- Exceptions:
  - none | <documented exception and justification>
```

Listing instruction paths alone is not compliance. Evidence must identify the implementation decision, local pattern, changed file, or validation that demonstrates the rule was applied.
