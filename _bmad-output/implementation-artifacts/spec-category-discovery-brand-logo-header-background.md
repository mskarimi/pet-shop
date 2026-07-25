---
title: 'Match Category Discovery Logo to Header Background'
type: 'chore'
created: '2026-07-25'
status: 'done'
route: 'one-shot'
---

# Match Category Discovery Logo to Header Background

## Intent

**Problem:** The minimal logo image had a white background that did not match the storefront header.

**Approach:** Use a new opaque `#FFFDF8` header-background image variant for the minimal `BrandLogo`.

## Suggested Review Order

- Selects the baked header-background image for every minimal-logo use.
  [`index.tsx:21`](../../apps/storefront/src/modules/common/components/logo/index.tsx#L21)

- Provides the exact header-background logo while preserving the original mark and dimensions.
  [`minimal-logo-header-card.png`](../../apps/storefront/public/images/brand/minimal-logo-header-card.png)
