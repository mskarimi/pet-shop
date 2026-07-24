---
title: 'Show product details in the main product section'
type: 'refactor'
created: '2026-07-24'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: '7583023fc2cbfb38b04545b10593f7a60979f269'
context:
  - '{project-root}/apps/storefront/AGENTS.md'
  - '{project-root}/apps/storefront/docs/ui/i18n-and-rtl.md'
  - '{project-root}/apps/storefront/docs/ui/styling-and-responsive.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Product attributes are separated from the title, price, variants, and purchase controls in a later `ProductDetailsSection`. This makes the central purchase decision area less informative and gives otherwise useful product facts a plain, table-like treatment.

**Approach:** Move the existing computed detail items into `ProductMainSection` and present them as a compact, responsive information grid with a relevant, non-interactive icon for each attribute. Keep the existing description content below the main section, without duplicating attributes or changing product data.

## Boundaries & Constraints

**Always:** Preserve the current product API data, translated labels, RTL reading order, title/gallery/purchase interactions, and conditional rendering when product fields are absent. Use the already-installed `@medusajs/icons` package, mark decorative icons `aria-hidden`, and maintain usable layouts from narrow phones through desktop.

**Ask First:** Adding fields beyond the five details already produced by `buildProductDetails`, changing product-detail data sources or API contracts, or changing the actual product description copy/behavior.

**Never:** Add dependencies, hard-code new UI text, duplicate a detail in more than one location, or change checkout/cart, pricing, variants, reviews, gallery, or related-products behavior.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Detail-rich product | One or more supported product attributes are populated | Main section renders a labeled icon card for each computed attribute; the lower section does not repeat them | N/A |
| Partial detail product | Any supported attributes are absent, including incomplete dimensions | Only available computed entries render; no empty cards or blank details heading appear | N/A |
| Description-only product | Description exists but no details are computed | Description remains in its current lower-page location; main section has no empty details panel | N/A |
| Details-only product | Details are computed but description is absent | Detail grid appears in the main section; no empty lower-page section is rendered | N/A |

</frozen-after-approval>

## Code Map

- `apps/storefront/src/views/product/index.tsx` -- assembles computed product details and currently routes them to the lower details section.
- `apps/storefront/src/views/product/sections/product-main-section.tsx` -- product title/gallery/purchase card; target presentation location.
- `apps/storefront/src/views/product/sections/product-details-section.tsx` -- owns the current lower description/details layout; will retain only lower-page description responsibility or be simplified accordingly.
- `apps/storefront/src/views/product/utils/index.ts` -- builds the ordered, localized set of detail items; preserves the existing availability and dimension rules.
- `apps/storefront/src/views/product/types/index.ts` -- shared `ProductDetailItem` data shape.

## Tasks & Acceptance

**Execution:**
- [x] `apps/storefront/src/views/product/index.tsx` -- pass the existing computed `details` list to the main section and stop rendering those items through the lower section -- establishes one authoritative product-detail location.
- [x] `apps/storefront/src/views/product/sections/product-main-section.tsx` -- render available detail items within the purchase-information column as a responsive, clearly labeled card grid using semantic list markup and attribute-appropriate Medusa icons -- makes information scannable without affecting the purchase controls.
- [x] `apps/storefront/src/views/product/sections/product-details-section.tsx` -- simplify its API and rendering to description-only content, returning `null` when absent -- prevents duplicate information and blank containers.

**Acceptance Criteria:**
- Given a product with material, origin, type, weight, or complete dimensions, when its detail page is rendered, then each available attribute appears once in `ProductMainSection` with its existing Persian label/value and a decorative icon.
- Given a product missing one or more supported attributes, when its detail page is rendered, then only populated entries appear and the grid stays balanced and readable on phone and desktop widths.
- Given any product description, when the page is rendered, then it remains as a lower-page semantic description section and is not visually mixed into the purchase options.
- Given a product without a description, when it has no lower-page content, then no empty `ProductDetailsSection` markup is rendered.
- Given a keyboard or screen-reader user, when the main detail grid is encountered, then it has an accessible localized section label, logical label/value order, and decorative icons are hidden from assistive technology.

## Spec Change Log

## Design Notes

The detail grid belongs after the subtitle and before the purchase-options divider, so product facts can inform selection without competing with price and actions. Each tile uses a subdued colored icon container, a compact muted label, and a strong value; the grid collapses to one column on compact screens and uses two columns where space permits. Icons map by stable detail label (material/type → `Tag`, origin → `Globe`, weight → `CubeSolid`, dimensions → `ArrowsPointingOut`) while unknown labels receive a neutral information icon.

## Verification

**Commands:**
- `pnpm --filter @petshop/storefront lint` -- expected: storefront lint completes without errors.
- `git diff --check` -- expected: no whitespace errors.

**Manual checks:**
- Render product states with all details, partial details, details only, and description only at approximately 320px, `md`, and desktop widths; verify Persian RTL order, no duplicate facts, no overflow, and purchase controls remain usable.
