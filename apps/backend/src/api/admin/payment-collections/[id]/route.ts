import { DELETE as nativeDELETE } from "@medusajs/medusa/api/admin/payment-collections/[id]/route"
import { getPaymentCollectionCart, guardCartMutation } from "../../../checkout-admission"

export const DELETE = guardCartMutation(nativeDELETE, getPaymentCollectionCart)
