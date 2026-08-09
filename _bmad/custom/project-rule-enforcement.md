# Project Rule Enforcement

This is a mandatory operating policy for every BMAD planning, implementation, story-authoring, code-generation, validation, and code-review run in this repository. Applicable `AGENTS.md` and `agent.md` instructions and task-relevant project documentation are enforceable technical constraints, not documentation to acknowledge after the fact.

## Project Rule Enforcement Gate

Before planning, modifying, generating, reviewing, or validating code, configuration, schemas, or task artifacts:

1. Determine every affected application from the task and proposed file list: `apps/storefront`, `apps/backend`, and/or `apps/cms`. Treat each affected application independently; do not import one application's rules into another unless they are explicitly shared.
2. Read repository-level instructions first. For each affected application, inspect only existing instruction paths in this hierarchy: `/agent.md`, `/AGENTS.md`, `/apps/agent.md`, `/apps/AGENTS.md`, `/apps/<project>/agent.md`, `/apps/<project>/AGENTS.md`, and nested `agent.md`/`AGENTS.md` files whose directory scopes a changed file. Do not invent missing files or directories.
3. Read the affected application's root instructions, then its more-specific nested instructions before touching files in their scope. Re-check this scope whenever the proposed file list enters another application or nested directory.
4. Discover task-relevant documentation separately for each affected application: first inspect its docs index, README, or navigation file when present; then search its `docs/` using feature, module/domain, modified path, framework, architecture layer, API/data model, UI/design system, testing, and operational/deployment keywords. Read referenced documents when required. Do not load unrelated docs merely for coverage, and never omit an applicable document to save tokens.
5. Resolve instruction scope in this order: the closest applicable nested instruction; its ancestor instructions; the affected application's root instructions; repository-level instructions. More-specific rules override more-general rules; project-specific rules override repository defaults for that project, while repository rules remain active unless explicitly overridden. Shared rules apply only when explicitly declared shared.
6. If applicable instructions conflict, inspect surrounding documentation and select the more-specific rule. If no rule is more specific or the conflict materially affects implementation, stop relying on assumptions, resolve it before proceeding, and report it in the final summary. If code and documentation conflict, identify the current canonical or superseding source; resolve in scope or report the mismatch.
7. Extract only task-relevant rules into separate per-application `## Active Implementation Constraints` checklists. Do not copy entire instruction files into a story or task artifact.
8. Inspect local implementations required by those rules before choosing an approach. Record the concrete files, services, hooks, modules, workflows, schemas, callers, tests, and documentation that establish the pattern.
9. Verify the proposed approach against every active constraint. Reject shortcuts that violate a rule even when they appear simpler. For multi-project work, also validate cross-project contracts (API schemas/errors/authentication, OpenAPI, shared types, and currency/data transformations as applicable).
10. Start implementation only after all prior steps are complete.
11. For server provisioning, deployment, deployment maintenance, or deployment QA/review, read `docs/deployment/policy.md` as a mandatory shared constraint. Verify executable deployment paths do not mutate UFW; UFW inspection is diagnostics-only, while service bindings and private-network controls enforce isolation.

For a requested production Medusa Backend seed, inspect the registered production seed mapping and its idempotency contract first, then use `scripts/deploy/run-backend-seed.sh <name>` and report the result. Do not independently probe host Node/Corepack/source dependencies, execute arbitrary paths, or substitute a custom runtime while the registered runner applies. New or non-idempotent seeds require an explicit production plan before registration or execution.

The checklists must remain active through planning, coding, testing, validation, review, and reporting. Before modifying each file, recompute its applicable scope from the task plus its repository, project, ancestor, and nearest instruction files. When work crosses into another project or a nested directory, reload and apply that scope before editing there.

## Active Implementation Constraints

Use this compact artifact section and tailor it to the task:

```md
## Active Implementation Constraints

- Affected applications: <separate scope for each application>
- Instructions reviewed: <path and controlling rule>
- Documentation reviewed: <path and task relevance>
- Architecture and local patterns: <required service/component/module/workflow evidence>
- Implementation constraints: <enforceable decision>
- Validation, tests, and required documentation updates: <command or companion change>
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
- instruction and documentation scope was applied independently for backend, storefront, CMS, and nested files; and
- the implementation evidence supports every active constraint.

For a React Query requirement, specifically verify there is no unnecessary direct component API request; queries and mutations use the established service layer; query keys and options follow local conventions; mutations update or invalidate the correct cache; loading and error states follow the existing behavior; and server/client boundaries and hydration are correct.

## Completion Gate and Report

Do not mark a task complete until applicable instructions were read, relevant rules became active constraints, the implementation demonstrably follows them, required companion changes are complete, and validation plus code review confirms compliance. The final task artifact and report must contain:

```md
## Project Rule Compliance

- Affected applications and separate constraint sets:
  - <application>: <scope>
- Instruction and documentation files reviewed:
  - <path>: <why relevant>
- Rules relevant to this task and their precedence:
  - <rule and controlling path>
- How they were applied:
  - <implementation evidence>
- Validation performed:
  - <command and result>
- Exceptions:
  - none | <documented exception and justification>
```

Listing instruction paths alone is not compliance. Evidence must identify the implementation decision, local pattern, changed file, or validation that demonstrates the rule was applied.
