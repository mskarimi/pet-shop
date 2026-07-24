---
title: 'Close mobile category sheet on selection'
type: 'bugfix'
created: '2026-07-24'
status: 'done'
route: 'one-shot'
---

# Close mobile category sheet on selection

## Intent

**Problem:** Selecting a category from the mobile category bottom sheet leaves the sheet open after navigation.

**Approach:** Control the mobile sheet locally and close it only from category navigation links.

## Suggested Review Order

- Keep sheet state local and wire the category-selection callback only into the mobile content.
  [`category-sidebar.tsx:255`](../../apps/storefront/src/views/category/components/category-sidebar.tsx#L255)

- Propagate the callback to every category link, including nested categories and “all categories”.
  [`category-sidebar.tsx:72`](../../apps/storefront/src/views/category/components/category-sidebar.tsx#L72)
