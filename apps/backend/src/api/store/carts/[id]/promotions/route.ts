import { POST as nativePOST, DELETE as nativeDELETE } from "@medusajs/medusa/api/store/carts/[id]/promotions/route"
import { guardCartMutation } from "../../../../checkout-admission"

export const POST = guardCartMutation(nativePOST)
export const DELETE = guardCartMutation(nativeDELETE)
