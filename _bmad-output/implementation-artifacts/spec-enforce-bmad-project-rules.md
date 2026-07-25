---
title: 'Enforce project agent rules in BMAD implementation workflows'
type: 'feature'
created: '2026-07-25'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: 'dc20fce'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/_bmad/config.toml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** BMAD loads project context but has no durable, explicit gate requiring implementation and review workflows to discover applicable `AGENTS.md`/`agent.md` files, turn task-relevant rules into constraints, inspect required local patterns, and verify the resulting code against them.

**Approach:** Add one committed project-rule-enforcement policy in BMAD's supported team-customization directory and load it into the developer agent, story authoring, implementation, unattended implementation, quick-development, and code-review workflows through sparse overrides. The policy will require evidence-based planning, per-file scope resolution, pattern-led implementation, compliance review, and a compact completion report.

## Boundaries & Constraints

**Always:** Use only `_bmad/custom/` team overrides and the fields exposed by each installed skill; preserve the installed skill files and their normal merge order; discover all case variants of `AGENTS.md`/`agent.md`; extract only rules relevant to the task; require existing-pattern inspection whenever a rule mandates an architecture or library; use a file-scoped constraint checklist; require concrete implementation and review evidence; and support backend, storefront, CMS, multi-app, and nested-directory tasks.

**Ask First:** Replacing a bundled workflow/template, adding a new BMAD skill, changing the application-level `AGENTS.md` rules, or adding dependencies.

**Never:** Edit installer-managed `_bmad/config.toml`, bundled `.agents/skills/**` workflow/template files, generated artifacts as a substitute for configuration, copy whole instruction files into story artifacts, treat path listing as compliance, or allow a task to complete with an undocumented unavoidable rule exception.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Storefront profile feature | API data plus `apps/storefront/AGENTS.md` | Inspect services, query keys/options/hooks, mutations, cache handling, SSR/client boundary, i18n, and shared components; plan React Query implementation | Reject direct component requests when the app rule requires service/query abstractions |
| Nested or multi-app change | Files span app roots or a nested instruction directory | Resolve and apply each file's ancestor rules independently | Halt and document an unresolved instruction conflict before implementation |
| Completion/review | Changed files and applicable constraints | Review required patterns, prohibited approaches, companion changes, and validation; report evidence | Do not mark complete while a required migration, API spec, translation, test, or validation is missing |

</frozen-after-approval>

## Code Map

- `_bmad/custom/project-rule-enforcement.md` -- canonical shared enforcement gate and implementation/review/completion contract.
- `_bmad/custom/bmad-agent-dev.toml` -- developer-agent policy loading and principles.
- `_bmad/custom/bmad-create-story.toml` -- require distilled project constraints in generated story guidance.
- `_bmad/custom/bmad-dev-story.toml` -- enforce the policy for approved-story execution.
- `_bmad/custom/bmad-dev-auto.toml` -- enforce the policy for unattended implementation and review.
- `_bmad/custom/bmad-quick-dev.toml` -- enforce the policy through quick planning, implementation, and completion.
- `_bmad/custom/bmad-code-review.toml` -- require instruction-aware code review.

## Tasks & Acceptance

**Execution:**
- [x] `_bmad/custom/project-rule-enforcement.md` -- define the Project Rule Enforcement Gate, active checklist, per-file scope process, mandatory pattern inspection, review gate, conflict protocol, completion criteria, and compact evidence format -- gives every attached workflow one authoritative policy.
- [x] `_bmad/custom/bmad-agent-dev.toml` -- append the shared policy as a persistent fact and add enforceable developer principles -- covers implementation-agent sessions.
- [x] `_bmad/custom/bmad-create-story.toml`, `_bmad/custom/bmad-dev-story.toml`, `_bmad/custom/bmad-dev-auto.toml`, `_bmad/custom/bmad-quick-dev.toml`, `_bmad/custom/bmad-code-review.toml` -- append the shared policy and an activation instruction tailored to each workflow's planning, implementation, review, or completion responsibility -- covers all supported entry points without copying vendor files.
- [x] `_bmad-output/implementation-artifacts/spec-enforce-bmad-project-rules.md` -- record resolved customization evidence, scenario validation results, and any exceptions -- makes the task auditable.

**Acceptance Criteria:**
- Given a task modifies any repository file, when an attached BMAD workflow begins implementation, then it resolves affected projects/directories, reads all applicable instruction-file variants, derives a compact active constraint checklist, inspects mandatory local patterns, and validates the approach before edits.
- Given an instruction requires a project pattern such as React Query, i18n, OpenAPI, migrations, or component reuse, when code is planned, implemented, or reviewed, then the workflow requires evidence of the existing pattern and rejects a conflicting shortcut.
- Given changes span backend, storefront, CMS, or nested instruction scopes, when a file is prepared or reviewed, then only its applicable rule hierarchy governs it and an unresolved conflict halts implementation.
- Given a BMAD workflow completes, when it reports the result, then it includes instruction paths, relevant rules, concrete application evidence, validation results, and documented exceptions.

## Design Notes

The installed customization schema intentionally permits additive `persistent_facts` and `activation_steps_*`, but not overriding vendor step logic or templates. A shared policy file is therefore the smallest supported durable mechanism: each sparse team override appends a reference to it, while the activation instruction makes the gate explicit before the workflow's main steps. Story authoring receives the same policy so it distills task-relevant constraints into developer guidance rather than copying instructions wholesale.

## Verification

**Commands:**
- `uv run _bmad/scripts/resolve_customization.py --skill .agents/skills/bmad-agent-dev --key agent` -- expected: resolved agent includes the shared policy and enforcement principle.
- `for skill in bmad-create-story bmad-dev-story bmad-dev-auto bmad-quick-dev bmad-code-review; do uv run _bmad/scripts/resolve_customization.py --skill ".agents/skills/$skill" --key workflow; done` -- expected: each resolved workflow includes the shared policy and its gate instruction.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Read the final policy against each requested hypothetical scenario: storefront profile loading/updating, backend API/schema work, CMS changes, multi-app changes, and nested `agent.md` scope; verify the required discovery, pattern inspection, implementation, review, and evidence behavior is explicit.

## Project Rule Compliance

- Instruction files reviewed:
  - `AGENTS.md`
  - `.agents/skills/bmad-agent-dev/customize.toml`
  - `.agents/skills/bmad-{create-story,dev-story,dev-auto,quick-dev,code-review}/customize.toml`
- Rules relevant to this task:
  - Use only the committed `_bmad/custom/` override mechanism; preserve bundled and installer-managed BMAD files; use the smallest scoped change and validate it.
- How they were applied:
  - Created one shared enforcement policy and six sparse overrides using only supported `persistent_facts`, `activation_steps_append`, and developer `principles` fields. The policy requires per-file instruction discovery, active constraints, pattern inspection, review, conflict handling, and compliance evidence.
- Validation performed:
  - Parsed all six TOML overrides with isolated `tomli` validation; checked every new file with `git diff --check --no-index`; manually verified the policy covers storefront React Query, backend/OpenAPI/migrations, CMS, multi-app, and nested-scope scenarios.
- Exceptions:
  - The installed resolver could not run because `uv` is absent and `/usr/bin/python3` is 3.9.6; the documented manual-merge fallback was used. No implementation-rule exception applies.
