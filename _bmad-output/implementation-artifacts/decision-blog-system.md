# Blog system decision record

## Decision

Reuse the Strapi `article`, `category`, `author`, `shared.seo`, and dynamic blocks. Public storefront paths are `/blog`, `/blog/category/[categorySlug]`, and stable `/blog/[articleSlug]`; category membership never changes an article URL.

## Rationale

The existing Draft & Publish article model and flat category model satisfy editorial needs. A server-only typed Strapi boundary isolates Strapi 5 responses, permits narrow published-only queries, and avoids browser tokens or a parallel Medusa client. Markdown is rendered as a safe subset with raw HTML treated as text; typed media/quote/slider blocks remain native components.

## Operations

ISR is one hour. A protected Strapi webhook invalidates blog/category/article/sitemap tags and paths. Preview is intentionally deferred; drafts are never fetched. Publishing schema changes require the CMS database audit, backup, backfill, rollout, and rollback steps documented in `apps/cms/docs/database/README.md`.

## Consequences

Editors use the current dynamic-zone editor and only published material is indexable. The initial taxonomy is flat; author archives, tags, comments, search, and localized CMS content are out of scope.
