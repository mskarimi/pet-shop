import { POST as nativePOST } from "@medusajs/medusa/api/admin/fulfillments/route"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { guardNativeOrderOperation } from "../sep-order-guard"

const guarded = guardNativeOrderOperation(nativePOST, "standalone", (req) => req.validatedBody.order_id)

export const POST: typeof nativePOST = async (req, res) => {
  const { order_id, items } = req.validatedBody
  if (!order_id.trim()) throw new MedusaError(MedusaError.Types.INVALID_DATA, "An order is required.")
  const ids = items.flatMap(({ line_item_id }) => line_item_id ? [line_item_id] : [])
  if (ids.length) {
    const { data: [order] } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order", filters: { id: order_id }, fields: ["id", "items.id"],
    })
    if (ids.some((id) => !order?.items?.some((item) => item?.id === id))) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Fulfillment items must belong to the supplied order.")
    }
  }
  return guarded(req, res)
}
