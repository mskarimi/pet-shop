import { POST as nativePOST } from "@medusajs/medusa/api/admin/orders/[id]/fulfillments/[fulfillment_id]/shipments/route"
import { guardNativeOrderOperation } from "../../../../../sep-order-guard"

export const POST = guardNativeOrderOperation(nativePOST, "ship")
