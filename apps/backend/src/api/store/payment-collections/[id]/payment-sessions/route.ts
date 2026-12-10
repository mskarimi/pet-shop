import { POST as nativePOST } from "@medusajs/medusa/api/store/payment-collections/[id]/payment-sessions/route"
import { guardCartMutation, getPaymentCollectionCart } from "../../../../checkout-admission"

export const POST = guardCartMutation(nativePOST, getPaymentCollectionCart)
