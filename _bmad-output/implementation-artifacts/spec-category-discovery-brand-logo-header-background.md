---
title: 'Match Category Discovery Logo to Header Background'
type: 'chore'
created: '2026-07-25'
status: 'done'
route: 'one-shot'
---

# Match Category Discovery Logo to Header Background

## Intent

**Problem:** The category discovery logo did not declare the same background token as its header.

**Approach:** Apply the header's `bg-muted` token directly to the existing minimal `BrandLogo` instance.

## Suggested Review Order

- Keeps the logo surface aligned with its containing category header.
  [`category-discovery.tsx:76`](../../apps/storefront/src/views/home/sections/category-discovery.tsx#L76)
