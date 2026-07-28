---
title: 'Fix blog rich-text emphasis'
type: 'bugfix'
created: '2026-07-28'
status: 'done'
route: 'one-shot'
---

# Fix blog rich-text emphasis

## Intent

**Problem:** Italic rich-text content on article detail pages was reset to normal styling, so emphasis was not visibly rendered. Bold text used an unnecessarily heavy weight rather than the bundled bold face.

**Approach:** Apply explicit italic and bold Tailwind utilities in the safe Markdown renderer, retaining semantic `em` and `strong` elements and the existing no-raw-HTML behavior.

## Suggested Review Order

**Rich-text emphasis rendering**

- Gives Markdown emphasis an explicit italic declaration and uses the bundled bold weight.
  [`markdown.tsx:61`](../../apps/storefront/src/views/blog/components/markdown.tsx#L61)

## Project Rule Compliance

- Instruction files reviewed: `AGENTS.md`, `apps/storefront/AGENTS.md`.
- Rules relevant to this task: retain Strapi's server-mapped, safe no-HTML Markdown path; keep the change scoped; run storefront lint and `git diff --check`.
- How they were applied: changed only the existing Markdown `strong`/`em` components; no API, data-boundary, or dependency changes.
- Validation performed: `git diff --check` passed; storefront lint could not start because the checked-in ESLint config imports a missing extensionless `eslint-config-next/core-web-vitals` module under Node 24.
- Exceptions: none.
