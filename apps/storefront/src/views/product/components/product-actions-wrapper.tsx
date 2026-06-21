import { HttpTypes } from "@medusajs/types"
import ProductActions from "./product-actions"
import { getProductActionsProduct } from "../services"

/**
 * Fetches real time pricing for a product and renders the product actions component.
 */
export default async function ProductActionsWrapper({
  id,
  region,
}: {
  id: string
  region: HttpTypes.StoreRegion
}) {
  const product = await getProductActionsProduct({ id, region })

  if (!product) {
    return null
  }

  return (
    <ProductActions
      handle={product.handle ?? ""}
      product={product}
      region={region}
    />
  )
}
