import { guardCartMutation } from "../../../../checkout-admission"
import { loadLoyaltyCartRoute } from "../../../loyalty-cart-route"

export const POST = guardCartMutation(loadLoyaltyCartRoute("store-credits").POST)
