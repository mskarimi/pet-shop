# Edge Case Hunter Review Request

Invoke the `bmad-review-edge-case-hunter` skill on this diff:

```diff
The product page now passes `buildProductDetails(product)` output to `ProductMainSection`.
The main section conditionally renders a two-column-at-`sm` semantic `<dl>` for every detail item.
Icons are selected by comparing each existing localized detail label to `t("product.material")`,
`t("product.type")`, `t("product.originCountry")`, `t("product.weight")`, and
`t("product.dimensions")`; unmatched labels use `InformationCircle`. Every icon is decorative.
The lower `ProductDetailsSection` now accepts only `product`, returns null if its trimmed
description is absent, and otherwise renders the pre-existing description article. It no longer
renders product detail items.
```
