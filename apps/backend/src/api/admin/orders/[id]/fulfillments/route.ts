import { POST as nativePOST } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/route"
import { withOrderOperation } from "../../../../../workflows/order/shipment-permission"

export const POST: typeof nativePOST = (req, res) =>
  withOrderOperation(req.scope, req.params.id, "fulfill", () => nativePOST(req, res), req.validatedBody.items)
