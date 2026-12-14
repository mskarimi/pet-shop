import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
  },
})
process.env.MEDUSA_INTERNAL_URL ??= "http://localhost:9000"
const {
  CART_LINE_ITEM_FIELDS,
  DEFAULT_CART_FIELDS,
} = jiti("../src/lib/data/cart-fields.ts")
const { cartService } = jiti("../src/lib/api/services/carts.ts")
const {
  CHECKOUT_CART_FIELDS,
  retrieveCheckoutCart,
} = jiti("../src/views/checkout/services/index.ts")
const { getCartLineItemImage } = jiti(
  "../src/lib/cart/line-item-image.ts",
)

const parseCartFields = (fields) =>
  fields
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean)

const legacyOrigin = "http://private-minio.test:9000"
const bucket = "pet-shop-medusa"

process.env.NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_ORIGINS = legacyOrigin
process.env.NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_BUCKET = bucket

const legacyMedia = (key) => `${legacyOrigin}/${bucket}/${key}`

test("uses the line-item thumbnail before current product media", () => {
  assert.equal(
    getCartLineItemImage({
      thumbnail: legacyMedia("snapshots/line-item.webp"),
      product: {
        thumbnail: legacyMedia("products/current.webp"),
        images: [{ url: legacyMedia("products/current-image.webp") }],
      },
    }),
    "/media/commerce/snapshots/line-item.webp",
  )
})

test("falls back to direct Cart product media", () => {
  assert.equal(
    getCartLineItemImage({
      thumbnail: null,
      product: {
        thumbnail: null,
        images: [{ url: legacyMedia("products/current-image.webp") }],
      },
    }),
    "/media/commerce/products/current-image.webp",
  )
})

test("does not produce an image source when Cart media is absent", () => {
  assert.equal(getCartLineItemImage({ thumbnail: null }), null)
})

test("requests direct Cart product images in every Cart field contract", () => {
  for (const fields of [
    CART_LINE_ITEM_FIELDS,
    DEFAULT_CART_FIELDS,
    CHECKOUT_CART_FIELDS,
  ]) {
    assert.ok(
      parseCartFields(fields).includes("*items.product.images"),
      `Expected exact *items.product.images projection in: ${fields}`,
    )
  }
})

test("uses the shared resolver in every Cart image surface", () => {
  const consumers = [
    "../src/modules/layout/components/cart-dropdown/index.tsx",
    "../src/views/cart/components/cart-item.tsx",
    "../src/views/checkout/components/checkout-preview-item.tsx",
  ]

  for (const consumer of consumers) {
    const source = readFileSync(new URL(consumer, import.meta.url), "utf8")

    assert.match(source, /getCartLineItemImage\(item\)/)
    assert.doesNotMatch(source, /item\.variant\?\.product\?\.images/)
  }
})

test("makes checkout inherit the shared Cart image field contract", async () => {
  const sharedTokens = parseCartFields(CART_LINE_ITEM_FIELDS)
  const checkoutTokens = new Set(parseCartFields(CHECKOUT_CART_FIELDS))

  for (const token of sharedTokens) {
    assert.ok(
      checkoutTokens.has(token),
      `Expected CHECKOUT_CART_FIELDS to include shared token: ${token}`,
    )
  }
  assert.ok(checkoutTokens.has("*items.product.images"))

  const originalRetrieve = cartService.retrieve
  let capturedCall = null
  cartService.retrieve = async (cartId, params) => {
    capturedCall = { cartId, params }
    return { cart: { id: cartId } }
  }

  try {
    const cart = await retrieveCheckoutCart("cart_test_images")
    assert.deepEqual(cart, { id: "cart_test_images" })
  } finally {
    cartService.retrieve = originalRetrieve
  }

  assert.equal(capturedCall?.cartId, "cart_test_images")
  assert.equal(capturedCall?.params?.fields, CHECKOUT_CART_FIELDS)

  const retrievedTokens = new Set(parseCartFields(capturedCall.params.fields))
  for (const token of sharedTokens) {
    assert.ok(
      retrievedTokens.has(token),
      `Expected checkout retrieval fields to include shared token: ${token}`,
    )
  }
  assert.ok(retrievedTokens.has("*items.product.images"))
})
