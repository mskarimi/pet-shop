import { POST as nativePOST, GET } from "@medusajs/medusa/api/store/carts/[id]/route"
import { guardCartMutation } from "../../../checkout-admission"

export const POST = guardCartMutation(nativePOST)
export { GET }
