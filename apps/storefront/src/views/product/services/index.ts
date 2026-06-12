import { listProducts } from "@lib/data/products"
import { getRegion } from "@lib/data/regions"
import { HttpTypes } from "@medusajs/types"

export async function getProductActionsProduct({
  id,
  region,
}: {
  id: string
  region: HttpTypes.StoreRegion
}) {
  return listProducts({
    queryParams: { id: [id] },
    regionId: region.id,
  }).then(({ response }) => response.products[0])
}

export async function getRelatedProducts({
  product,
  countryCode,
}: {
  product: HttpTypes.StoreProduct
  countryCode: string
}): Promise<{
  region: HttpTypes.StoreRegion | null
  products: HttpTypes.StoreProduct[]
}> {
  const region = await getRegion(countryCode)

  if (!region) {
    return { region: null, products: [] }
  }

  const queryParams: HttpTypes.StoreProductListParams = {}

  if (region.id) {
    queryParams.region_id = region.id
  }

  if (product.collection_id) {
    queryParams.collection_id = [product.collection_id]
  }

  if (product.tags) {
    queryParams.tag_id = product.tags
      .map((tag) => tag.id)
      .filter(Boolean) as string[]
  }

  queryParams.is_giftcard = false

  const products = await listProducts({
    queryParams,
    countryCode,
  }).then(({ response }) => {
    return response.products.filter(
      (responseProduct) => responseProduct.id !== product.id,
    )
  })

  return { region, products }
}
