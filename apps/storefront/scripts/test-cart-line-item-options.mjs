import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url)
const { CART_LINE_ITEM_FIELDS } = jiti("../src/lib/data/cart-fields.ts")
const { getLineItemOptions } = jiti(
  "../src/modules/common/components/line-item-options/utils.ts",
)

test("resolves one meaningful selected option", () => {
  assert.deepEqual(
    getLineItemOptions({
      options: [{ value: "2kg", option: { title: "Weight" } }],
    }),
    [{ title: "Weight", value: "2kg" }],
  )
})

test("keeps multiple selected options in Medusa response order", () => {
  assert.deepEqual(
    getLineItemOptions({
      options: [
        { value: "Black", option: { title: "Color" } },
        { value: "Large", option: { title: "Size" } },
      ],
    }),
    [
      { title: "Color", value: "Black" },
      { title: "Size", value: "Large" },
    ],
  )
})

test("omits default, malformed, and empty option data", () => {
  assert.deepEqual(getLineItemOptions({ title: "Default variant" }), [])
  assert.deepEqual(
    getLineItemOptions({
      options: [
        { value: "Black" },
        { value: "", option: { title: "Color" } },
        { value: "  ", option: { title: "Size" } },
        { value: "Large", option: { title: "" } },
      ],
    }),
    [],
  )
})

test("structured options win over a generic variant title", () => {
  assert.deepEqual(
    getLineItemOptions({
      title: "Black / Large",
      options: [{ value: "Black", option: { title: "Color" } }],
    }),
    [{ title: "Color", value: "Black" }],
  )
})

test("requests selected option values and their product-option relation", () => {
  assert.match(CART_LINE_ITEM_FIELDS, /\*items\.variant\.options/)
  assert.match(CART_LINE_ITEM_FIELDS, /\*items\.variant\.options\.option/)
})

test("keeps the shared order line-item consumer supplied with option data", () => {
  const orderFields = [
    "../src/lib/api/services/orders.ts",
    "../src/lib/data/orders.ts",
  ].map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))

  for (const fields of orderFields) {
    assert.match(fields, /\*items\.variant\.options/)
    assert.match(fields, /\*items\.variant\.options\.option/)
  }
})

test("header, cart, and checkout consume the same shared option component", () => {
  const consumers = [
    "../src/modules/layout/components/cart-dropdown/index.tsx",
    "../src/views/cart/components/cart-item.tsx",
    "../src/views/checkout/components/checkout-preview-item.tsx",
  ]

  for (const consumer of consumers) {
    const source = readFileSync(new URL(consumer, import.meta.url), "utf8")

    assert.match(source, /<LineItemOptions/)
    assert.doesNotMatch(source, /variant\?\.options/)
  }
})

test("line-item option test attributes are stable strings, not variant objects", () => {
  const source = readFileSync(
    new URL(
      "../src/modules/common/components/line-item-options/index.tsx",
      import.meta.url,
    ),
    "utf8",
  )

  assert.doesNotMatch(source, /"data-value"\?: HttpTypes\.StoreProductVariant/)
  assert.doesNotMatch(source, /data-value=\{item\.variant\}/)
})
