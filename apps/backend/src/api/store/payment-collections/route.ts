import { POST as nativePOST } from "@medusajs/medusa/api/store/payment-collections/route"
import { guardCartMutation } from "../../checkout-admission"

export const POST = guardCartMutation(nativePOST, (req) => req.validatedBody.cart_id)
