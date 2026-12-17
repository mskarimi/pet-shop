import type { MedusaStoreRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  isPresent,
  MedusaError,
  QueryContext,
} from "@medusajs/framework/utils"
import { wrapProductsWithTaxPrices } from "@medusajs/medusa/api/store/products/helpers"
import { wrapVariantsWithInventoryQuantityForSalesChannel } from "@medusajs/medusa/api/utils/middlewares/products/variant-inventory-quantity"

import {
  type PriceRankableProduct,
  type RankingVariant,
  resolveProductListOrder,
  sortProductsByEffectivePrice,
} from "./listing-sort"

const PRICE_RANKING_BATCH_SIZE = 500
const PRICE_RANKING_FIELDS = [
  "id",
  "variants.id",
  "variants.manage_inventory",
  "variants.allow_backorder",
  "variants.calculated_price.*",
]

type QueryService = {
  graph: (
    queryOptions: {
      entity: string
      fields: string[]
      filters?: Record<string, unknown>
      pagination?: {
        skip?: number
        take?: number | null
        order?: Record<string, "ASC" | "DESC">
      }
      context?: Record<string, unknown>
    },
    options?: {
      cache?: { enable: boolean }
      locale?: string
    },
  ) => Promise<{
    data: Array<Record<string, unknown>>
    metadata?: {
      count?: number
      skip?: number
      take?: number
    }
  }>
}

type ProductWithVariants = Record<string, unknown> &
  PriceRankableProduct & {
    variants?: RankingVariant[]
  }

function buildPricingQueryContext(req: MedusaStoreRequest): Record<string, unknown> {
  const context: Record<string, unknown> = {}

  if (req.pricingContext && isPresent(req.pricingContext)) {
    context.variants = {
      calculated_price: QueryContext(req.pricingContext),
    }
  }

  return context
}

async function fetchAllEligiblePriceCandidates(
  query: QueryService,
  filters: Record<string, unknown>,
  context: Record<string, unknown>,
): Promise<ProductWithVariants[]> {
  const candidates: ProductWithVariants[] = []
  let skip = 0

  while (true) {
    const { data = [], metadata } = await query.graph({
      entity: "product",
      fields: PRICE_RANKING_FIELDS,
      filters,
      pagination: {
        skip,
        take: PRICE_RANKING_BATCH_SIZE,
        order: { id: "ASC" },
      },
      context,
    })

    const batch = data as ProductWithVariants[]
    candidates.push(...batch)
    skip += batch.length

    const total = metadata?.count
    if (
      batch.length < PRICE_RANKING_BATCH_SIZE ||
      (typeof total === "number" && skip >= total)
    ) {
      break
    }
  }

  return candidates
}

export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const query = req.scope.resolve(
    ContainerRegistrationKeys.QUERY,
  ) as unknown as QueryService

  const validatedQuery = (
    req as MedusaStoreRequest & { validatedQuery?: Record<string, unknown> }
  ).validatedQuery
  const rawOrder =
    typeof validatedQuery?.order === "string"
      ? validatedQuery.order
      : typeof req.query?.order === "string"
        ? req.query.order
        : undefined

  const resolvedOrder = resolveProductListOrder(rawOrder)
  const configuredFields = req.queryConfig?.fields ?? []
  const withInventoryQuantity = configuredFields.some((field) =>
    field.includes("variants.inventory_quantity"),
  )
  const graphFields = withInventoryQuantity
    ? configuredFields.filter(
        (field) => !field.includes("variants.inventory_quantity"),
      )
    : [...configuredFields]

  const context = buildPricingQueryContext(req)
  const offset = req.queryConfig?.pagination?.skip ?? 0
  const limit = req.queryConfig?.pagination?.take ?? 50

  if (resolvedOrder.mode === "graph") {
    const { data: products = [], metadata } = await query.graph(
      {
        entity: "product",
        fields: graphFields,
        filters: req.filterableFields,
        pagination: {
          ...req.queryConfig?.pagination,
          order: resolvedOrder.order,
        },
        context,
      },
      {
        cache: { enable: true },
        locale: req.locale,
      },
    )

    if (withInventoryQuantity) {
      await wrapVariantsWithInventoryQuantityForSalesChannel(
        req,
        (products as ProductWithVariants[]).flatMap(
          (product) => product.variants ?? [],
        ) as never,
      )
    }

    await wrapProductsWithTaxPrices(req, products as never)

    res.json({
      products,
      count: metadata?.count ?? products.length,
      offset: metadata?.skip ?? offset,
      limit: metadata?.take ?? limit,
    })
    return
  }

  if (!isPresent(req.pricingContext)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "region_id is required when sorting products by price",
    )
  }

  const candidates = await fetchAllEligiblePriceCandidates(
    query,
    req.filterableFields ?? {},
    context,
  )

  const managedVariants = candidates
    .flatMap((product) => product.variants ?? [])
    .filter(
      (variant) =>
        Boolean(variant?.id) &&
        Boolean(variant.manage_inventory) &&
        !variant.allow_backorder,
    )

  if (managedVariants.length > 0) {
    await wrapVariantsWithInventoryQuantityForSalesChannel(
      req,
      managedVariants as never,
    )
  }

  const ranked = sortProductsByEffectivePrice(candidates, resolvedOrder.direction)
  const totalCount = ranked.length
  const pageIds = ranked.slice(offset, offset + limit).map((product) => product.id)

  if (pageIds.length === 0) {
    res.json({
      products: [],
      count: totalCount,
      offset,
      limit,
    })
    return
  }

  const { data: hydratedProducts = [] } = await query.graph(
    {
      entity: "product",
      fields: graphFields,
      filters: { id: pageIds },
      context,
    },
    {
      cache: { enable: true },
      locale: req.locale,
    },
  )

  const productsById = new Map(
    (hydratedProducts as ProductWithVariants[]).map((product) => [
      product.id,
      product,
    ]),
  )
  const orderedProducts = pageIds
    .map((id) => productsById.get(id))
    .filter((product): product is ProductWithVariants => Boolean(product))

  if (withInventoryQuantity) {
    await wrapVariantsWithInventoryQuantityForSalesChannel(
      req,
      orderedProducts.flatMap((product) => product.variants ?? []) as never,
    )
  }

  await wrapProductsWithTaxPrices(req, orderedProducts as never)

  res.json({
    products: orderedProducts,
    count: totalCount,
    offset,
    limit,
  })
}
