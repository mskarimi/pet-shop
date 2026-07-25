# Blind Hunter Review Prompt

Invoke the `bmad-review-adversarial-general` skill on the uncommitted changes for the `enforce-bmad-project-rules` task.

Review these files as a new-file diff against `/dev/null`:

- `_bmad/custom/project-rule-enforcement.md`
- `_bmad/custom/bmad-agent-dev.toml`
- `_bmad/custom/bmad-create-story.toml`
- `_bmad/custom/bmad-dev-story.toml`
- `_bmad/custom/bmad-dev-auto.toml`
- `_bmad/custom/bmad-quick-dev.toml`
- `_bmad/custom/bmad-code-review.toml`
- `_bmad-output/implementation-artifacts/spec-enforce-bmad-project-rules.md`

Verify that the supported `_bmad/custom/` customization surface is used correctly, every intended implementation/review entry point loads the shared policy, no installer-managed or bundled files were modified, and the policy genuinely requires implementation evidence rather than superficial instruction-file acknowledgement. Report only actionable findings with file and line evidence.
