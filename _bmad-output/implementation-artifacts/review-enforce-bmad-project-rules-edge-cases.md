# Edge Case Hunter Review Prompt

Invoke the `bmad-review-edge-case-hunter` skill on the uncommitted changes for the `enforce-bmad-project-rules` task.

Review these files as a new-file diff against `/dev/null`:

- `_bmad/custom/project-rule-enforcement.md`
- `_bmad/custom/bmad-agent-dev.toml`
- `_bmad/custom/bmad-create-story.toml`
- `_bmad/custom/bmad-dev-story.toml`
- `_bmad/custom/bmad-dev-auto.toml`
- `_bmad/custom/bmad-quick-dev.toml`
- `_bmad/custom/bmad-code-review.toml`
- `_bmad-output/implementation-artifacts/spec-enforce-bmad-project-rules.md`

Walk the enforcement flow for: a storefront profile query/mutation using React Query; backend API plus schema migration; CMS change; multi-app change; and a nested directory with its own `agent.md`. Check rule precedence, per-file scope reloads, pattern inspection, conflict handling, review coverage, completion evidence, TOML merge semantics, and the unavailable-resolver fallback. Report only unhandled edge cases with file and line evidence.
