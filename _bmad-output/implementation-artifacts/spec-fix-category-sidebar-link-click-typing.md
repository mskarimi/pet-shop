---
title: 'Fix category sidebar link click typing'
type: 'bugfix'
created: '2026-07-24'
status: 'done'
route: 'one-shot'
---

# Fix category sidebar link click typing

## Intent

**Problem:** `CategorySidebar` passes an anchor mouse-event handler to `LocalizedClientLink`, but the wrapper incorrectly accepts only a zero-argument callback.

**Approach:** Type the shared link props from Next.js `Link` while retaining its string-only `href` contract.

## Suggested Review Order

- Verify the shared link exposes native Next.js link event props. [`localized-client-link/index.tsx:6`](../../apps/storefront/src/modules/common/components/localized-client-link/index.tsx#L6)
