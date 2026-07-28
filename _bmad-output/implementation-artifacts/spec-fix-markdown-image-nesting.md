---
title: 'Fix Markdown image paragraph nesting'
type: 'bugfix'
created: '2026-07-28'
status: 'done'
route: 'one-shot'
---

# Fix Markdown image paragraph nesting

## Intent

**Problem:** The Markdown image renderer produced a block-level `figure` with `figcaption` inside a Markdown paragraph, causing React invalid-nesting warnings on article detail pages.

**Approach:** Render trusted Markdown images as responsive image content that remains valid inside paragraphs; retain alt text for accessibility and do not repurpose it as a visible caption.

## Suggested Review Order

**Safe Markdown image rendering**

- Keeps image URL validation while ensuring the renderer returns phrasing content valid within paragraphs.
  [`markdown.tsx:13`](../../apps/storefront/src/views/blog/components/markdown.tsx#L13)

- Retains paragraph typography while avoiding nested `figure` and `figcaption` elements.
  [`markdown.tsx:56`](../../apps/storefront/src/views/blog/components/markdown.tsx#L56)
