import { POST as nativePOST } from "@medusajs/medusa/api/admin/orders/[id]/cancel/route"
import { guardNativeOrderOperation } from "../../../sep-order-guard"

export const POST = guardNativeOrderOperation(nativePOST, "cancel")
