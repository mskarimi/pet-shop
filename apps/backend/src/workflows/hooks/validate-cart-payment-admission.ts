import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { MathBN, MedusaError } from "@medusajs/framework/utils"
import { SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { checkoutAdmissions, checkoutOwner, paymentInProgress } from "../cart/admission"
import { loadSepCart, matchesPurchaseSnapshot } from "../cart/sep-purchase"

type Cart = {
  total: number
  currency_code: string
  payment_collection?: {
    id: string
    payment_sessions?: { id: string; provider_id: string; amount: number; currency_code: string }[]
  }
  credit_lines?: { reference: string }[]
}

completeCartWorkflow.hooks.validate(async ({ input, cart: workflowCart }, { container }) => {
  const cart: Cart = workflowCart
  const admission = await checkoutAdmissions(container).activeForCart(input.id)
  const owner = checkoutOwner.getStore()
  if (admission && (owner?.id !== admission.id || owner.method !== admission.method)) {
    throw paymentInProgress()
  }

  const sessions = cart.payment_collection?.payment_sessions ?? []
  const hasSep = sessions.some(({ provider_id }) => provider_id === SEP_PROVIDER_ID)
  if (hasSep || admission?.method === "sep") {
    const [session] = sessions
    if (
      admission?.method !== "sep"
      || admission.status !== "verified"
      || !admission.verified_at
      || !admission.gateway_transaction_id
      || !admission.amount
      || !admission.verified_amount
      || owner?.id !== admission.id
      || sessions.length !== 1
      || session.provider_id !== SEP_PROVIDER_ID
      || session.id !== admission.payment_session_id
      || cart.payment_collection?.id !== admission.payment_collection_id
      || cart.currency_code !== "irr"
      || session.currency_code !== "irr"
      || !MathBN.eq(cart.total, admission.amount)
      || !MathBN.eq(session.amount, admission.amount)
      || !MathBN.eq(admission.verified_amount, admission.amount)
    ) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "پرداخت سپ تأیید نشده است.")
    }
    const currentCart = await loadSepCart(container, input.id)
    if (!currentCart || !matchesPurchaseSnapshot(currentCart, admission.purchase_snapshot)) throw paymentInProgress()
  }

  if (cart.credit_lines?.some(({ reference }) => reference === "store-credit")
      && (admission?.method !== "wallet" || owner?.id !== admission.id)) {
    throw paymentInProgress()
  }
})
