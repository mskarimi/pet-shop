import { POST as nativePOST, DELETE as nativeDELETE } from "@medusajs/medusa/api/store/carts/[id]/line-items/[line_id]/route"
import { guardCartMutation } from "../../../../../checkout-admission"

export const POST = guardCartMutation(nativePOST)
export const DELETE = guardCartMutation(nativeDELETE)
