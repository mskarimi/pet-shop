import { HttpTypes } from "@medusajs/types"
import { listProducts } from "@lib/data/products"

export async function getHomeProducts(region: HttpTypes.StoreRegion) {
  const {
    response: { products },
  } = await listProducts({
    regionId: region.id,
    queryParams: {
      limit: 12,
      fields: "*variants.calculated_price,+metadata,+tags,*images",
    },
  })

  return {
    popularProducts: products.slice(0, 8),
    bestSellerProducts: products.slice(4, 12),
  }
}
