import { POST as nativePOST } from "@medusajs/medusa/api/store/carts/[id]/customer/route"
import { guardCartMutation } from "../../../../checkout-admission"

export const POST = guardCartMutation(nativePOST)
