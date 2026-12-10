import { POST as nativePOST } from "@medusajs/medusa/api/admin/payments/[id]/capture/route"
import { guardNativePaymentOperation } from "../../../sep-order-guard"

export const POST = guardNativePaymentOperation(nativePOST)
