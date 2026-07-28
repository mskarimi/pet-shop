---
title: 'Fix blog API dynamic segment conflict'
type: 'bugfix'
created: '2026-07-28'
status: 'done'
route: 'one-shot'
---

# Fix blog API dynamic segment conflict

## Intent

**Problem:** Next dev rejects sibling blog API routes because the shared segment is named `[articleSlug]` in one path and `[articleId]` in the other.

**Approach:** Rename both route folders to the neutral `[article]` segment and map that parameter to each handler’s existing slug or ID local variable, preserving all public endpoint URLs and behavior.

## Suggested Review Order

**Compatible route segments**

- Uses one dynamic segment name while retaining the existing article-read URL semantics.
  [`route.ts:5`](../../apps/storefront/src/app/api/blog/articles/[article]/route.ts#L5)

- Keeps the nested view endpoint and ID handling unchanged behind the compatible segment.
  [`route.ts:5`](../../apps/storefront/src/app/api/blog/articles/[article]/view/route.ts#L5)
