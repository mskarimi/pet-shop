import { randomUUID } from "node:crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createPriceListsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows"

import { startSepTestApp } from "../sep-app"

jest.setTimeout(120_000)

const PRODUCT_FIELDS =
  "*variants.calculated_price,+variants.inventory_quantity,*variants.images,+metadata,+tags,"

type ProductDto = {
  id: string
  title: string
  created_at: string
  variants?: Array<{
    id: string
    manage_inventory?: boolean
    allow_backorder?: boolean
    inventory_quantity?: number
    calculated_price?: {
      calculated_amount?: number
    }
  }>
}

type ProductsResponse = {
  products: ProductDto[]
  count: number
  offset: number
  limit: number
}

describe("GET /store/products filtering, global sorting, and pagination", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let regionId: string
  let salesChannelId: string
  let otherSalesChannelId: string
  let stockLocationId: string
  let publishableKey: string
  let otherPublishableKey: string
  let catAId: string
  let catBId: string

  let pTieTime1Id: string
  let pTieTime2Id: string
  let pCheaperOosId: string
  let pPriceTieSaleId: string
  let pPriceTieBaseId: string
  let pAllOosId: string
  let pUnpricedId: string
  let pDraftId: string
  let pOtherChannelId: string
  let pOtherCatId: string

  function compareIds(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0
  }

  async function storeGet(path: string, key = publishableKey) {
    const response = await fetch(`${app.baseUrl}${path}`, {
      headers: {
        "x-publishable-api-key": key,
      },
    })
    return {
      status: response.status,
      body: (await response.json()) as ProductsResponse & { message?: string },
    }
  }

  async function setInventoryStock(variantId: string, stockedQuantity: number) {
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data: variants } = await query.graph({
      entity: "product_variant",
      fields: ["id", "inventory_items.inventory_item_id"],
      filters: { id: variantId },
    })
    const inventoryItemId = (
      variants[0] as {
        inventory_items?: Array<{ inventory_item_id?: string }>
      }
    )?.inventory_items?.[0]?.inventory_item_id
    if (!inventoryItemId) {
      throw new Error(`No inventory item found for variant ${variantId}`)
    }
    await createInventoryLevelsWorkflow(app.container).run({
      input: {
        inventory_levels: [
          {
            inventory_item_id: inventoryItemId,
            location_id: stockLocationId,
            stocked_quantity: stockedQuantity,
          },
        ],
      },
    })
  }

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID().slice(0, 8)

    const {
      result: [region],
    } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: `Listing Region ${suffix}`,
            currency_code: "irr",
          },
        ],
      },
    })
    regionId = region.id

    const salesChannelModule = container.resolve(Modules.SALES_CHANNEL)
    const primaryChannel = await salesChannelModule.createSalesChannels({
      name: `Listing Channel ${suffix}`,
    })
    const secondaryChannel = await salesChannelModule.createSalesChannels({
      name: `Listing Other Channel ${suffix}`,
    })
    salesChannelId = primaryChannel.id
    otherSalesChannelId = secondaryChannel.id

    const {
      result: [key, otherKey],
    } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title: `Listing Key ${suffix}`,
            type: "publishable",
            created_by: "",
          },
          {
            title: `Listing Other Key ${suffix}`,
            type: "publishable",
            created_by: "",
          },
        ],
      },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: key.id, add: [salesChannelId] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: otherKey.id, add: [otherSalesChannelId] },
    })
    publishableKey = key.token
    otherPublishableKey = otherKey.token

    const {
      result: [location],
    } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Listing Stock ${suffix}` }] },
    })
    stockLocationId = location.id
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: stockLocationId, add: [salesChannelId] },
    })

    const {
      result: [catA, catB],
    } = await createProductCategoriesWorkflow(container).run({
      input: {
        product_categories: [
          {
            name: `Category A ${suffix}`,
            handle: `listing-cat-a-${suffix}`,
            is_active: true,
            is_internal: false,
          },
          {
            name: `Category B ${suffix}`,
            handle: `listing-cat-b-${suffix}`,
            is_active: true,
            is_internal: false,
          },
        ],
      },
    })
    catAId = catA.id
    catBId = catB.id

    const { result: createdProducts } = await createProductsWorkflow(
      container,
    ).run({
      input: {
        products: [
          {
            title: `Tie Time 1 ${suffix}`,
            handle: `tie-time-1-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-tt1-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 500_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Tie Time 2 ${suffix}`,
            handle: `tie-time-2-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-tt2-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 400_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Cheaper OOS ${suffix}`,
            handle: `cheaper-oos-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Pack", values: ["CheapOOS", "PricedInStock"] }],
            variants: [
              {
                title: "CheapOOS",
                sku: `sku-oos-${suffix}`,
                manage_inventory: true,
                allow_backorder: false,
                options: { Pack: "CheapOOS" },
                prices: [{ amount: 50_000, currency_code: "irr" }],
              },
              {
                title: "PricedInStock",
                sku: `sku-instock-${suffix}`,
                manage_inventory: true,
                allow_backorder: false,
                options: { Pack: "PricedInStock" },
                prices: [{ amount: 200_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Price Tie Sale ${suffix}`,
            handle: `price-tie-sale-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-pts-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 300_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Price Tie Base ${suffix}`,
            handle: `price-tie-base-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-ptb-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 150_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `All OOS ${suffix}`,
            handle: `all-oos-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-alloos-${suffix}`,
                manage_inventory: true,
                allow_backorder: false,
                options: { Size: "S" },
                prices: [{ amount: 10_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Unpriced ${suffix}`,
            handle: `unpriced-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-unpriced-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 99, currency_code: "usd" }],
              },
            ],
          },
          {
            title: `Draft Excluded ${suffix}`,
            handle: `draft-excluded-${suffix}`,
            status: "draft",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-draft-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 1_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Other Channel Excluded ${suffix}`,
            handle: `other-channel-excluded-${suffix}`,
            status: "published",
            sales_channels: [{ id: otherSalesChannelId }],
            category_ids: [catAId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-other-ch-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 1_000, currency_code: "irr" }],
              },
            ],
          },
          {
            title: `Other Category Excluded ${suffix}`,
            handle: `other-cat-excluded-${suffix}`,
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            category_ids: [catBId],
            options: [{ title: "Size", values: ["S"] }],
            variants: [
              {
                title: "S",
                sku: `sku-other-cat-${suffix}`,
                manage_inventory: false,
                options: { Size: "S" },
                prices: [{ amount: 1_000, currency_code: "irr" }],
              },
            ],
          },
        ],
      },
    })

    const byTitle = (prefix: string) =>
      createdProducts.find((p) => p.title.startsWith(prefix))!

    const pTieTime1 = byTitle("Tie Time 1")
    const pTieTime2 = byTitle("Tie Time 2")
    const pCheaperOos = byTitle("Cheaper OOS")
    const pPriceTieSale = byTitle("Price Tie Sale")
    const pPriceTieBase = byTitle("Price Tie Base")
    const pAllOos = byTitle("All OOS")
    const pUnpriced = byTitle("Unpriced")

    pTieTime1Id = pTieTime1.id
    pTieTime2Id = pTieTime2.id
    pCheaperOosId = pCheaperOos.id
    pPriceTieSaleId = pPriceTieSale.id
    pPriceTieBaseId = pPriceTieBase.id
    pAllOosId = pAllOos.id
    pUnpricedId = pUnpriced.id
    pDraftId = byTitle("Draft Excluded").id
    pOtherChannelId = byTitle("Other Channel Excluded").id
    pOtherCatId = byTitle("Other Category Excluded").id

    await setInventoryStock(
      pCheaperOos.variants.find((v) => v.title === "CheapOOS")!.id,
      0,
    )
    await setInventoryStock(
      pCheaperOos.variants.find((v) => v.title === "PricedInStock")!.id,
      5,
    )
    await setInventoryStock(pAllOos.variants[0].id, 0)

    await createPriceListsWorkflow(container).run({
      input: {
        price_lists_data: [
          {
            title: `Sale Price List ${suffix}`,
            description: "Regional sale price override",
            type: "sale",
            status: "active",
            prices: [
              {
                variant_id: pPriceTieSale.variants[0].id,
                currency_code: "irr",
                amount: 150_000,
              },
            ],
          },
        ],
      },
    })

    // Assign deterministic created_at timestamps, including equal newest timestamps for pTieTime1 and pTieTime2.
    const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg("product")
      .whereIn("id", [pTieTime1Id, pTieTime2Id])
      .update({ created_at: new Date("2026-06-10T00:00:00.000Z") })
    await pg("product")
      .where("id", pCheaperOosId)
      .update({ created_at: new Date("2026-06-05T00:00:00.000Z") })
    await pg("product")
      .where("id", pPriceTieSaleId)
      .update({ created_at: new Date("2026-06-04T00:00:00.000Z") })
    await pg("product")
      .where("id", pPriceTieBaseId)
      .update({ created_at: new Date("2026-06-03T00:00:00.000Z") })
    await pg("product")
      .where("id", pAllOosId)
      .update({ created_at: new Date("2026-06-02T00:00:00.000Z") })
    await pg("product")
      .where("id", pUnpricedId)
      .update({ created_at: new Date("2026-06-01T00:00:00.000Z") })
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  it("defaults to newest first without order param, breaks equal timestamps by id, and paginates with final partial page", async () => {
    const expectedTimeTie = [pTieTime1Id, pTieTime2Id].sort(compareIds)
    const expectedOrder = [
      ...expectedTimeTie,
      pCheaperOosId,
      pPriceTieSaleId,
      pPriceTieBaseId,
      pAllOosId,
      pUnpricedId,
    ]

    const commonQuery = `region_id=${encodeURIComponent(regionId)}&category_id=${encodeURIComponent(catAId)}&fields=${encodeURIComponent(PRODUCT_FIELDS)}`

    const fullDefault = await storeGet(`/store/products?${commonQuery}&limit=20&offset=0`)
    expect(fullDefault.status).toBe(200)
    expect(fullDefault.body.count).toBe(7)
    expect(fullDefault.body.products.map((p) => p.id)).toEqual(expectedOrder)
    expect(fullDefault.body.products.map((p) => p.id)).not.toContain(pDraftId)
    expect(fullDefault.body.products.map((p) => p.id)).not.toContain(pOtherChannelId)
    expect(fullDefault.body.products.map((p) => p.id)).not.toContain(pOtherCatId)

    const fullExplicit = await storeGet(
      `/store/products?${commonQuery}&order=-created_at&limit=20&offset=0`,
    )
    expect(fullExplicit.status).toBe(200)
    expect(fullExplicit.body.products.map((p) => p.id)).toEqual(expectedOrder)

    // Verify equal timestamp tie-breaking across page boundary (limit=1).
    const tiePage1 = await storeGet(`/store/products?${commonQuery}&limit=1&offset=0`)
    const tiePage2 = await storeGet(`/store/products?${commonQuery}&limit=1&offset=1`)
    expect(tiePage1.body.products.map((p) => p.id)).toEqual([expectedTimeTie[0]])
    expect(tiePage2.body.products.map((p) => p.id)).toEqual([expectedTimeTie[1]])

    // Verify multi-page slices and final partial page (3 + 3 + 1).
    const p1 = await storeGet(`/store/products?${commonQuery}&limit=3&offset=0`)
    const p2 = await storeGet(`/store/products?${commonQuery}&limit=3&offset=3`)
    const p3 = await storeGet(`/store/products?${commonQuery}&limit=3&offset=6`)
    const p4 = await storeGet(`/store/products?${commonQuery}&limit=3&offset=9`)

    expect(p1.body.count).toBe(7)
    expect(p1.body.products.map((p) => p.id)).toEqual(expectedOrder.slice(0, 3))
    expect(p2.body.products.map((p) => p.id)).toEqual(expectedOrder.slice(3, 6))
    expect(p3.body.products.map((p) => p.id)).toEqual(expectedOrder.slice(6, 7))
    expect(p4.body.products).toEqual([])
  })

  it("sorts globally by lowest purchasable regional price asc and desc, placing unpriced/unavailable last in both directions", async () => {
    const expectedPriceTie = [pPriceTieSaleId, pPriceTieBaseId].sort(compareIds)
    const expectedUnpricedTie = [pAllOosId, pUnpricedId].sort(compareIds)

    const expectedAsc = [
      ...expectedPriceTie, // 150_000
      pCheaperOosId, // 200_000 (ignores 50_000 out-of-stock variant)
      pTieTime2Id, // 400_000
      pTieTime1Id, // 500_000
      ...expectedUnpricedTie, // no priced purchasable variant -> always last
    ]

    const expectedDesc = [
      pTieTime1Id, // 500_000
      pTieTime2Id, // 400_000
      pCheaperOosId, // 200_000
      ...expectedPriceTie, // 150_000, tie broken by id ASC
      ...expectedUnpricedTie, // still last in descending mode!
    ]

    const baseQuery = `region_id=${encodeURIComponent(regionId)}&category_id=${encodeURIComponent(catAId)}&fields=${encodeURIComponent(PRODUCT_FIELDS)}`

    for (const [mode, expected] of [
      ["price_asc", expectedAsc],
      ["price_desc", expectedDesc],
    ] as const) {
      const full = await storeGet(`/store/products?${baseQuery}&order=${mode}&limit=20&offset=0`)
      expect(full.status).toBe(200)
      expect(full.body.count).toBe(7)
      expect(full.body.products.map((p) => p.id)).toEqual(expected)

      const p1 = await storeGet(`/store/products?${baseQuery}&order=${mode}&limit=3&offset=0`)
      const p2 = await storeGet(`/store/products?${baseQuery}&order=${mode}&limit=3&offset=3`)
      const p3 = await storeGet(`/store/products?${baseQuery}&order=${mode}&limit=3&offset=6`)
      const p4 = await storeGet(`/store/products?${baseQuery}&order=${mode}&limit=3&offset=9`)

      expect(p1.body.count).toBe(7)
      expect(p1.body.products.map((p) => p.id)).toEqual(expected.slice(0, 3))
      expect(p2.body.products.map((p) => p.id)).toEqual(expected.slice(3, 6))
      expect(p3.body.products.map((p) => p.id)).toEqual(expected.slice(6, 7))
      expect(p4.body.products).toEqual([])
    }

    // Confirm secondary sales channel isolation only returns pOtherChannelId in catA.
    const otherChannelResp = await storeGet(
      `/store/products?region_id=${encodeURIComponent(regionId)}&category_id=${encodeURIComponent(catAId)}&order=price_asc`,
      otherPublishableKey,
    )
    expect(otherChannelResp.status).toBe(200)
    expect(otherChannelResp.body.count).toBe(1)
    expect(otherChannelResp.body.products.map((p) => p.id)).toEqual([pOtherChannelId])

    // Confirm catB filter isolation returns only pOtherCatId.
    const otherCatResp = await storeGet(
      `/store/products?region_id=${encodeURIComponent(regionId)}&category_id=${encodeURIComponent(catBId)}&order=price_desc`,
    )
    expect(otherCatResp.status).toBe(200)
    expect(otherCatResp.body.count).toBe(1)
    expect(otherCatResp.body.products.map((p) => p.id)).toEqual([pOtherCatId])
  })

  it("rejects price sorting when pricing context (region_id) is missing and exposes OpenAPI docs", async () => {
    const missingRegion = await storeGet(
      `/store/products?category_id=${encodeURIComponent(catAId)}&order=price_asc`,
    )
    expect(missingRegion.status).toBe(400)

    const path = `/store/products?category_id=${encodeURIComponent(catAId)}&limit=20`
    const ascending = await storeGet(`${path}&order=id`)
    const descending = await storeGet(`${path}&order=-id`)
    expect(ascending.status).toBe(200)
    expect(descending.status).toBe(200)
    const ids = ascending.body.products.map(({ id }) => id)
    expect(ids).toHaveLength(7)
    expect(ids).toEqual([...ids].sort())
    expect(descending.body.products.map(({ id }) => id)).toEqual([...ids].reverse())

    const docsResp = await fetch(`${app.baseUrl}/api-docs`)
    expect(docsResp.status).toBe(200)
    const docs = (await docsResp.json()) as {
      paths: Record<
        string,
        {
          get?: {
            parameters?: Array<{ name: string; schema?: { type?: string; default?: string; enum?: string[] }; description?: string }>
          }
        }
      >
    }
    const orderParam = docs.paths["/store/products"]?.get?.parameters?.find(
      (param) => param.name === "order",
    )
    expect(orderParam?.schema).toEqual({ type: "string", default: "-created_at" })
    expect(orderParam?.description).toContain("-id")
  })
})
