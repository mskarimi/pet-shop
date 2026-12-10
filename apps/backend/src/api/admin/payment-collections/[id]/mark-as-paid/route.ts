import { POST as nativePOST } from "@medusajs/medusa/api/admin/payment-collections/[id]/mark-as-paid/route"
import { getPaymentCollectionCart, guardCartMutation } from "../../../../checkout-admission"

export const POST = guardCartMutation(nativePOST, getPaymentCollectionCart)
