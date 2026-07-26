Invoke the `bmad-review-adversarial-general` skill on this diff:

```diff
diff --git a/apps/storefront/src/app/(main)/categories/[category]/page.tsx b/apps/storefront/src/app/(main)/categories/[category]/page.tsx
index 4d92295..3e687df 100644
--- a/apps/storefront/src/app/(main)/categories/[category]/page.tsx
+++ b/apps/storefront/src/app/(main)/categories/[category]/page.tsx
@@ -15,6 +15,8 @@ import {
 import CategoryTemplate from "@views/category"
 import type { SortOptions } from "@views/category/components/sidebar-sort-filter"
 
+export const revalidate = 3600
+export const dynamicParams = false
+
 type Props = {
```

The new `_bmad-output/implementation-artifacts/spec-category-top-level-isr.md` specifies that static parameters remain restricted to level-0 category handles, the category route revalidates every hour, and ungenerated handles must not dynamically render. Review only correctness and regressions attributable to this implementation.
