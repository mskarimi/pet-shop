import { HttpTypes } from "@medusajs/types"
import { listProducts } from "@lib/data/products"

export async function getHomeProducts(region: HttpTypes.StoreRegion) {
  const {
    response: { products },
  } = await listProducts({
    regionId: region.id,
    queryParams: {
      limit: 8,
      order: "-created_at",
    },
  })

  return products
}
