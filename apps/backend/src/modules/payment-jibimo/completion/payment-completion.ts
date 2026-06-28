import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow, processPaymentWorkflow } from "@medusajs/medusa/core-flows"

import type { GatewayVerificationResult, JibimoCompletionResult } from "./types"

const getOrderId = (value: unknown): string | null => {
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>
    if (typeof object.id === "string" && object.id.startsWith("order_")) return object.id
    if (object.order && typeof object.order === "object" && typeof (object.order as Record<string, unknown>).id === "string") {
      return (object.order as Record<string, string>).id
    }
  }
  return null
}

const sameAmount = (left: unknown, right: number): boolean => Number(left) === Number(right)

export const completeVerifiedJibimoPayment = async (container: MedusaContainer, verification: GatewayVerificationResult): Promise<JibimoCompletionResult> => {
  if (!verification.success) {
    throw new Error(verification.failureReason ?? "Jibimo payment was not successful")
  }
  if (verification.gateway !== "jibimo") {
    throw new Error("Unsupported payment gateway")
  }

  const query = container.resolve("query") as { graph: (input: unknown) => Promise<{ data: unknown[] }> }
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "completed_at",
      "total",
      "currency_code",
      "items.id",
      "shipping_address.id",
      "shipping_methods.id",
      "payment_collection.id",
      "payment_collection.amount",
      "payment_collection.currency_code",
      "payment_collection.payment_sessions.id",
      "payment_collection.payment_sessions.amount",
      "payment_collection.payment_sessions.currency_code",
      "payment_collection.payment_sessions.provider_id",
    ],
    filters: { id: verification.cartId },
  })

  const cart = data[0] as Record<string, any> | undefined
  if (!cart) throw new Error("Cart was not found")
  if (!Array.isArray(cart.items) || cart.items.length === 0) throw new Error("Cart has no items")
  if (!cart.shipping_address) throw new Error("Cart is missing a shipping address")
  if (!Array.isArray(cart.shipping_methods) || cart.shipping_methods.length === 0) throw new Error("Cart is missing a shipping method")

  const collection = cart.payment_collection as Record<string, any> | undefined
  if (!collection?.id) throw new Error("Cart is missing a payment collection")
  if (verification.paymentCollectionId && collection.id !== verification.paymentCollectionId) throw new Error("Payment collection mismatch")
  if (collection.currency_code && collection.currency_code !== verification.currencyCode) throw new Error("Payment currency mismatch")
  if (!sameAmount(collection.amount ?? cart.total, verification.amount)) throw new Error("Payment amount mismatch")

  const sessions = Array.isArray(collection.payment_sessions) ? collection.payment_sessions : []
  const session = sessions.find((candidate: Record<string, any>) => candidate.id === verification.paymentSessionId) ?? sessions[0]
  if (!session?.id) throw new Error("Payment session was not found")
  if (session.currency_code && session.currency_code !== verification.currencyCode) throw new Error("Payment session currency mismatch")
  if (!sameAmount(session.amount ?? verification.amount, verification.amount)) throw new Error("Payment session amount mismatch")

  if (cart.completed_at) {
    return { orderId: null, order: null, alreadyCompleted: true }
  }

  await processPaymentWorkflow(container).run({
    input: { action: "authorized", data: { session_id: session.id, amount: verification.amount } },
  })

  const { result } = await completeCartWorkflow(container).run({ input: { id: verification.cartId } })
  return { orderId: getOrderId(result), order: result, alreadyCompleted: false }
}
