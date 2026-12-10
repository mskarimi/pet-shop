import { POST as nativePOST } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/cancel/route"
import { withOrderSettlement } from "../../../../../../../workflows/order/shipment-permission"

export const POST: typeof nativePOST = (req, res) =>
  withOrderSettlement(req.scope, req.params.id, () => nativePOST(req, res))
