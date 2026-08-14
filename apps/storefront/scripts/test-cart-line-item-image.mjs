import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { createJiti } from "jiti"

const jiti = createJiti(import.meta.url)
const {
  CART_LINE_ITEM_FIELDS,
  DEFAULT_CART_FIELDS,
} = jiti("../src/lib/data/cart-fields.ts")
const { getCartLineItemImage } = jiti(
  "../src/lib/cart/line-item-image.ts",
)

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
  assert.match(CART_LINE_ITEM_FIELDS, /\*items\.product\.images/)
  assert.match(DEFAULT_CART_FIELDS, /\*items\.product\.images/)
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

test("makes checkout inherit the shared Cart image field contract", () => {
  const source = readFileSync(
    new URL("../src/views/checkout/services/index.ts", import.meta.url),
    "utf8",
  )

  assert.match(source, /CART_LINE_ITEM_FIELDS/)
})
