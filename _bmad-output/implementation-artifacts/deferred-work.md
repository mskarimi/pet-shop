- source_spec: `_bmad-output/implementation-artifacts/spec-storefront-blog-article-detail-visual-redesign.md`
  summary: Repair the storefront ESLint ESM import for `eslint-config-next/core-web-vitals` so lint and build linting can run.
  evidence: The configured storefront lint command fails before evaluating source files because Node cannot resolve the extensionless ESM import.
- source_spec: `_bmad-output/implementation-artifacts/spec-storefront-blog-article-detail-visual-redesign.md`
  summary: Resolve the existing conflicting dynamic segment names under `src/app/api/blog/articles` to permit local dev-server browser validation.
  evidence: Next dev aborts with `You cannot use different slug names for the same dynamic path ('articleId' !== 'articleSlug')` before serving `/blog`.
- source: [Storefront view dependencies](../../apps/storefront/docs/structure/folder-structure.md#view-dependencies)
  status: completed
  summary: Move the shared `SortOptions` type from `src/views/category/components/sidebar-sort-filter.tsx` to `src/types/category-sort.ts` and update all consumers.
  evidence: `src/queries/keys.ts`, `src/queries/category-products.ts`, and `src/lib/util/sort-products.ts` previously imported `SortOptions` from the category sidebar component.
  acceptance: All consumers import the type from its new home. Query keys, the `created_at` default, and the three sort values remain identical.
  resolution: Moved `SortOptions` to `apps/storefront/src/types/category-sort.ts` and updated all consumers (`sidebar-sort-filter.tsx`, category constants/types, `queries/keys.ts`, `queries/category-products.ts`, `lib/util/sort-products.ts`, and category route pages) to import from `types/category-sort`. Verified via `pnpm --filter @petshop/storefront lint`, `tsc --noEmit --incremental false`, and stale-reference grep.
- source: [Storefront view dependencies](../../apps/storefront/docs/structure/folder-structure.md#view-dependencies)
  status: completed
  summary: Move `getCategoryTree`, its `flattenCategories` dependency, and `getCategoryHref` from `src/views/category/utils/index.ts` to `src/lib/util/category-navigation.ts` and update their consumers.
  evidence: The server navbar loader, layout, and other views previously imported navigation helpers from the category view.
  acceptance: All consumers import the moved helpers from their new home. Tree order and cycle handling, category URL parameters, and pagination reset remain identical.
  resolution: Moved `flattenCategories`, `getCategoryTree`, and `getCategoryHref` to `apps/storefront/src/lib/util/category-navigation.ts`, retained unrelated category utilities in `src/views/category/utils/index.ts`, and updated all consumers (`lib/data/navbar-categories.ts`, `modules/layout/templates/nav/category-navigation.tsx`, `views/home/*`, `views/category/*`, `views/product/index.tsx`, and `scripts/test-navbar-category-cache.mjs`). Verified with `node --test apps/storefront/scripts/test-navbar-category-cache.mjs` (7/7 passing), `lint`, and `tsc`.
- source: [Storefront view dependencies](../../apps/storefront/docs/structure/folder-structure.md#view-dependencies)
  status: completed
  summary: Move `Thumbnail` from the product view to `src/components/ui/product-thumbnail.tsx` and update its consumers.
  evidence: The cart, checkout, orders, and legacy layout and order modules previously imported the product view's thumbnail component.
  acceptance: All consumers import the component from the UI layer and retain the same image fallback, sizes, and test IDs.
  resolution: Moved `Thumbnail` from `apps/storefront/src/views/product/components/thumbnail.tsx` to `apps/storefront/src/components/ui/product-thumbnail.tsx` without introducing a client boundary and updated all 7 consumers (`product-preview.tsx`, `cart-item.tsx`, `checkout-preview-item.tsx`, `order-card.tsx`, `items-section.tsx`, `cart-dropdown/index.tsx`, `modules/order/components/item/index.tsx`) to import from `@components/ui/product-thumbnail`. Verified via `lint`, `tsc`, and stale-reference grep.
