import { POST as nativePOST } from "@medusajs/medusa/api/admin/payment-collections/[id]/payment-sessions/route"
import { getPaymentCollectionCart, guardCartMutation } from "../../../../checkout-admission"

export const POST = guardCartMutation(nativePOST, getPaymentCollectionCart)
