---
title: 'Data-driven home-page redesign'
type: 'feature'
created: '2026-07-25'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'fe54223'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/apps/storefront/AGENTS.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The current home page presents fabricated brands, campaigns, blog cards, popularity/best-seller labels, ratings, statistics, and unsupported subscription/newsletter flows. Its product rows are arbitrary slices of one list and category links do not reflect the actual catalog hierarchy.

**Approach:** Replace it with a server-rendered, RTL-first discovery page built from the active Medusa dog/cat hierarchy, region-priced newest products, real brand assets, and existing product/category routes. Keep optional editorial content as a data-only future boundary.

## Boundaries & Constraints

**Always:** Use real server data, existing Tailwind tokens and Persian i18next copy; preserve Medusa price units and existing routes; query only demonstrated `GET /store/products` parameters; hide optional data when unavailable; remove all fabricated claims/ratings/content from production output.

**Ask First:** Adding a CMS integration, blog route/schema, promotion/brand model, or a new verified shipping-policy claim.

**Never:** Invent products, categories, images, campaigns, sales/popularity signals, reviews, customer statistics, delivery promises, or newsletter/subscription behavior; hard-code category IDs/handles; duplicate the mega menu.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Catalog available | Iran region, active roots, newest products | Dog/cat entry cards and real price-bearing product row link to their existing routes | N/A |
| Missing root/image/product | API omits a category, thumbnail, or products | Omit missing category/product section; retain visual category fallback without fabricated copy | No empty carousel, broken image, or invented item |
| CMS unavailable | No normalized editorial list | Blog section is absent; the prepared component accepts only future real data | No request, mock article, or dead link |

</frozen-after-approval>

## Discovery & Design Decision

**Assessment/inventory:** The seed reliably creates 98 active public categories under two roots, `سگ` and `گربه`, with rank-ordered groups/leaves; it does not seed catalog products, collections, brands, promotions, metadata, images, or sales data. `listCategories` is server-capable and returns the hierarchy. `listProducts` supplies region-calculated prices, inventory, images, tags, and metadata; the existing category query proves `category_id` and `order: created_at`. The storefront has real product/category/cart/account/checkout/wallet flows, a hierarchical mega menu, and logo assets/tokens. Strapi only has template Article/Author/Category/Global/About models and no storefront integration. The only verified fulfillment configuration is a zero-cost Iran-wide shipping option; no speed/threshold/customer-count claim is safe.

**Section order and contract:**

| Section | Purpose / action | Source, rendering, reuse / empty state | Responsive, SEO, future dependency |
|---|---|---|---|
| Brand hero + search | Explain the store and begin dog/cat shopping or product search | Logo asset, runtime root categories, existing `SearchInput`, `Button`, `HomeLink`; server-rendered; omit an unavailable root CTA | Stacked mobile, two-column desktop; semantic H1 and crawlable category links; no CMS |
| Pet entry points | Surface the two meaningful catalog roots without reproducing navigation | `listCategories` root tree + existing `CategoryCard` adapted for runtime data; server-rendered; section omitted if neither root exists | Two varied visual cards at all widths; links distribute authority to root categories; no CMS |
| New arrivals | Let shoppers compare currently available catalog products and enter PDPs or add available variants to cart | `listProducts` with Iran region, price/image/inventory fields, `order: created_at`, `limit`; server-rendered, with the existing functional common `ProductCard` as the client leaf and `ProductCarousel`; omit when empty | Horizontal touch carousel on mobile; canonical product links and `/categories?sortBy=created_at`; no CMS |
| Category needs | Deep-link the highest-ranked children across real dog/cat trees, complementing mega menu | Hierarchy children selected by persisted `rank`, not hard-coded handles; server-rendered; reuse a purpose-built compact link grid; omit empty root groups | Scroll-safe compact mobile grid, expanded desktop bands; links to existing category routes; no CMS |
| Checkout capabilities | Guide ready shoppers to cart/account without unverified fulfillment slogans | Existing static routes and verified online payment/wallet checkout/account functionality; server-rendered; always visible as navigation, not a claim | Compact icon-led links on mobile; internal links; no CMS |
| Editorial boundary | Reserve a visually compatible slot for real advice later | A presentation component receiving normalized future article data only; not rendered now | Never renders empty; future links/structured content belong to blog task; requires CMS service/route work |

**Excluded:** Collections, tags, brands, discounts, campaigns, popularity/best-sellers, reviews, testimonials, newsletter, and blog previews lack a real, integrated source. Free/fast shipping, authenticity, return guarantees, and numbers are excluded because policy/supporting data is insufficient.

**Architecture:** Keep `(main)/page.tsx` server-first. `HomeView` loads category hierarchy and newest products in parallel after region resolution and passes serializable data to presentational sections. Retain client code only inside the existing carousel and functional common product card. Remove the common card's metadata-derived rating/review treatment because the project has no review model; retain its real add-to-cart, inventory, calculated-price, and genuine sale behavior. Use the existing sage/olive/orange/cream/card tokens, IRANSans, rounded/large radii, logical RTL classes, `next/image`, and visible keyboard focus states.

**Risks:** Production catalog may initially be empty and category thumbnails are not modeled; graceful omission and brand-mark/CSS decoration prevent fake content. `created_at` ordering is currently demonstrated by the catalog query, but the OpenAPI snapshot has no core query schemas; reuse the typed Medusa contract, not a new guessed API filter.

## Code Map

- `apps/storefront/src/app/(main)/page.tsx` -- existing server entry and metadata.
- `apps/storefront/src/views/home/*` -- current fabricated sections and home data orchestration to replace.
- `apps/storefront/src/lib/data/{categories,products}.ts` -- server data wrappers.
- `apps/storefront/src/queries/category-products.ts` -- evidence for category and creation-date filter semantics.
- `apps/storefront/src/components/ui/{category-card,product-carousel}.tsx` -- reusable discovery primitives.
- `apps/storefront/src/modules/common/components/product-card/index.tsx` -- functional price/inventory/cart card that must not display unsupported ratings.
- `apps/storefront/src/lib/i18n/locales/fa/common.json` -- Persian UI copy.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/views/home/*` -- replace fabricated configuration/sections with server-composed category, newest-product, capability, and future-editorial-boundary sections.
- [x] `apps/storefront/src/modules/common/components/product-card/index.tsx` -- remove metadata-derived rating/review display while preserving genuine price, sale, stock, and cart behavior.
- [x] `apps/storefront/src/lib/i18n/locales/fa/common.json` -- add grouped Persian copy for the redesigned UI.
- [x] `_bmad-output/implementation-artifacts/spec-home-data-driven-redesign.md` -- retain this discovery and section contract with the implementation record.

**Acceptance Criteria:**
- Given the seeded hierarchy is available, when the home page renders, then it links from runtime-derived dog/cat categories and their ranked child needs using valid category routes.
- Given priced products exist, when the home page renders, then a server-rendered newest-products section uses actual calculated prices and product links without popularity, sale, rating, or review fabrication.
- Given products/categories/editorial data are absent, when the page renders, then unsupported sections are omitted cleanly and no mock content, broken image, or dead CTA appears.
- Given a Persian mobile or desktop visitor, when they navigate the page, then layout remains RTL, responsive, keyboard-accessible, and uses existing tokens/assets.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront exec tsc --noEmit` -- expected: no TypeScript errors.
- `pnpm --filter @petshop/storefront lint` -- expected: no lint errors.
- `pnpm --filter @petshop/storefront build` -- expected: production build succeeds.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:** Home at 320px, `md`, and desktop; category/product absence; real thumbnail absence; RTL focus order; hero/search/category/product/internal links; no unsupported claims or fabricated content.

## Implementation Record

**Files created/modified:** Replaced the home composition and product selection service; added `sections/category-discovery.tsx` and `sections/checkout-capabilities.tsx`; updated the hero, product showcase, Persian copy, and shared product card; removed the unused mock home constants, sections, slider hook, types, and link wrapper.

**Implementation decisions:** Categories and products are loaded concurrently on the server and independently fall back to `[]`; roots and children are rank-sorted at runtime, with child links generated by the existing category URL helper. New arrivals request the established Medusa creation-date ordering in descending order and reuse the existing interactive product card, which retains price, real sale, stock, variant, and cart behavior. Metadata ratings/review counts were removed because no review model exists.

**Deviation/risk resolution:** The approved discovery table mentioned search, but no search route/query exists; the visual-only search control was removed rather than presenting an unsupported action. The future editorial boundary remains documented only and does not render or fetch data.

**Verification:** `corepack pnpm --filter @petshop/storefront build` compiled and generated all routes successfully. `git diff --check` passed. Direct lint is blocked before analysis by the existing `eslint-config-next/core-web-vitals` ESM resolution error. Standard `tsc --noEmit` is blocked by TypeScript 6 deprecation errors; with those suppressed, only pre-existing errors remain in layout CSS imports, price utility nullability, product query typing, and OTP form typing.

**Manual validation:** Source review verified empty category/product fallbacks, absent-thumbnail fallback through the shared card, rank-derived valid category links, real product links/cart leaf, RTL logical layout/focus classes, and mobile-first `xsmall`/`small`/`medium` layouts. Browser runtime verification was not available because the page requires a live Medusa region/catalog backend.

**Completion status:** Complete; reviewer findings for unavailable category/product data, oversized category lists, newest ordering, and hero CTA density were addressed. No Ask First boundary was crossed.

## Suggested Review Order

**Server data composition**

- Loads real catalog data concurrently and keeps optional failures off the page.
  [`index.tsx:18`](../../apps/storefront/src/views/home/index.tsx#L18)

- Requests region-priced products in newest-first creation order.
  [`index.ts:4`](../../apps/storefront/src/views/home/services/index.ts#L4)

**Shopping discovery**

- Builds ranked category paths from the runtime hierarchy, including missing-child behavior.
  [`category-discovery.tsx:16`](../../apps/storefront/src/views/home/sections/category-discovery.tsx#L16)

- Keeps the hero brand-led while exposing only the ranked primary entry paths.
  [`hero-section.tsx:8`](../../apps/storefront/src/views/home/sections/hero-section.tsx#L8)

**Product integrity and copy**

- Retains stock, cart, price, and genuine sale rendering without review fabrication.
  [`product-card/index.tsx:295`](../../apps/storefront/src/modules/common/components/product-card/index.tsx#L295)

- Adds the Persian labels used by the data-driven home composition.
  [`common.json:329`](../../apps/storefront/src/lib/i18n/locales/fa/common.json#L329)
