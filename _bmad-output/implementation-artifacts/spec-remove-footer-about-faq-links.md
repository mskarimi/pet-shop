---
title: 'Remove About Us and FAQ footer links'
type: 'chore'
created: '2026-08-11'
status: 'done'
route: 'one-shot'
---

# Remove About Us and FAQ footer links

## Intent

**Problem:** The footer exposes placeholder About Us and FAQ links that should no longer be visible.

**Approach:** Remove both entries from the existing footer link data, then delete the footer-only placeholder behavior and localized strings they exclusively used.

## Suggested Review Order

- Removes the two requested entries while retaining the company and support link groups.
  [index.tsx:13](../../apps/storefront/src/modules/layout/templates/footer/index.tsx#L13)

- Simplifies rendering after no footer links need placeholder semantics.
  [footer-link-list.tsx:3](../../apps/storefront/src/modules/layout/templates/footer/footer-link-list.tsx#L3)

- Deletes the Persian translations no longer consumed by the footer.
  [common.json:451](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L451)
