import { guardCartMutation } from "../../../../checkout-admission"
import { loadLoyaltyCartRoute } from "../../../loyalty-cart-route"

const native = loadLoyaltyCartRoute("gift-cards")
export const POST = guardCartMutation(native.POST)
export const DELETE = guardCartMutation(native.DELETE)
