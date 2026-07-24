# Blind Hunter Review Request

Invoke the `bmad-review-adversarial-general` skill on this diff:

```diff
diff --git a/apps/storefront/src/views/product/index.tsx b/apps/storefront/src/views/product/index.tsx
@@ -35,8 +35,9 @@ export function Product({
         region={region}
         images={images}
         reviewSummary={reviewSummary}
+        details={details}
       />
-      <ProductDetailsSection product={product} details={details} />
+      <ProductDetailsSection product={product} />

diff --git a/apps/storefront/src/views/product/sections/product-details-section.tsx b/apps/storefront/src/views/product/sections/product-details-section.tsx
@@
-import { ProductDetailItem } from "../types"
@@
-  details,
 }: {
   product: HttpTypes.StoreProduct
-  details: ProductDetailItem[]
 }) {
   const hasDescription = Boolean(product.description?.trim())
-  const hasDetails = details.length > 0

-  if (!hasDescription && !hasDetails) {
+  if (!hasDescription) {
     return null
   }
@@
-    <section className="content-container mt-10 grid gap-6 md:grid-cols-[1.2fr_0.8fr]">
-      {hasDescription && (
-        <article>…description…</article>
-      )}
-      {hasDetails && (
-        <article>…details list…</article>
-      )}
+    <section className="content-container mt-10">
+      <article>…existing description…</article>
     </section>
   )
 }

diff --git a/apps/storefront/src/views/product/sections/product-main-section.tsx b/apps/storefront/src/views/product/sections/product-main-section.tsx
@@
+import { ArrowsPointingOut, CubeSolid, Globe, InformationCircle, Tag } from "@medusajs/icons"
@@
+const getDetailIcon = (label: string) => {
+  if (label === t("product.material") || label === t("product.type")) return <Tag aria-hidden="true" />
+  if (label === t("product.originCountry")) return <Globe aria-hidden="true" />
+  if (label === t("product.weight")) return <CubeSolid aria-hidden="true" />
+  if (label === t("product.dimensions")) return <ArrowsPointingOut aria-hidden="true" />
+  return <InformationCircle aria-hidden="true" />
+}
@@
+  details: ProductDetailItem[]
@@
+            {details.length > 0 && (
+              <section aria-labelledby="product-details-heading">
+                <div>…localized details heading…</div>
+                <dl className="grid gap-2 sm:grid-cols-2">
+                  {details.map((item) => (
+                    <div key={item.label} className="…">
+                      <span aria-hidden="true">{getDetailIcon(item.label)}</span>
+                      <div>
+                        <dt>{item.label}</dt>
+                        <dd>{item.value}</dd>
+                      </div>
+                    </div>
+                  ))}
+                </dl>
+              </section>
+            )}
```
