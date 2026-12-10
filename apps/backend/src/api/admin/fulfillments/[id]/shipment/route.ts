import { POST as nativePOST } from "@medusajs/medusa/api/admin/fulfillments/[id]/shipment/route"
import { refetchFulfillment } from "@medusajs/medusa/api/admin/fulfillments/helpers"
import { createOrderShipmentWorkflow } from "@medusajs/medusa/core-flows"
import { withOrderOperation } from "../../../../../workflows/order/shipment-permission"
import { orderForFulfillment } from "../../../sep-order-guard"

export const POST: typeof nativePOST = async (req, res) => {
  const orderId = await orderForFulfillment(req)
  if (!orderId) return nativePOST(req, res)
  await withOrderOperation(req.scope, orderId, "ship", async (sep) => {
    if (!sep) return nativePOST(req, res)
    await createOrderShipmentWorkflow(req.scope).run({
      input: {
        order_id: orderId,
        fulfillment_id: req.params.id,
        // The order workflow registers all items from the linked fulfillment.
        items: [],
        labels: req.validatedBody.labels,
        created_by: req.auth_context.actor_id,
      },
    })
    const fulfillment = await refetchFulfillment(req.params.id, req.scope, req.queryConfig.fields)
    res.json({ fulfillment })
  })
}
