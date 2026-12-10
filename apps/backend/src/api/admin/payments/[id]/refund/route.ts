import { POST as nativePOST } from "@medusajs/medusa/api/admin/payments/[id]/refund/route"
import { guardNativePaymentOperation } from "../../../sep-order-guard"

export const POST = guardNativePaymentOperation(nativePOST)
