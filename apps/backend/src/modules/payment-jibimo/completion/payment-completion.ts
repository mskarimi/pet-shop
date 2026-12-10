import { checkoutAdmissions, paymentInProgress, withCartAdmission } from "../../../workflows/cart/admission"
import type { IPaymentModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { capturePaymentWorkflow, completeCartWorkflow } from "@medusajs/medusa/core-flows"

import type { GatewayVerificationResult, JibimoCompletionResult } from "./types"
import { toNumberAmount } from "../utils"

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

const sameAmount = (left: unknown, right: number): boolean => toNumberAmount(left) === toNumberAmount(right)

type PaymentForCapture = {
  id: string
  amount?: unknown
  captured_at?: unknown
  payment_session?: { id?: string } | null
  captures?: { id?: string; amount?: unknown; raw_amount?: unknown }[]
}

const findOrderIdForCart = async (query: { graph: (input: unknown) => Promise<{ data: unknown[] }> }, cartId: string): Promise<string | null> => {
  const { data } = await query.graph({
    entity: "order_cart",
    fields: ["order_id"],
    filters: { cart_id: cartId },
  })

  const orderCart = data[0] as Record<string, unknown> | undefined
  return typeof orderCart?.order_id === "string" ? orderCart.order_id : null
}

const getWorkflowErrorMessage = (value: unknown): string => {
  if (value instanceof Error && value.message) return value.message
  if (value && typeof value === "object") {
    const object = value as Record<string, any>
    if (typeof object.message === "string" && object.message) return object.message
    if (typeof object.error?.message === "string" && object.error.message) return object.error.message
    if (typeof object.failure?.message === "string" && object.failure.message) return object.failure.message
    if (typeof object.error === "string" && object.error) return object.error
  }
  return "Payment completion failed"
}

const isPaymentCaptured = (payment: PaymentForCapture): boolean => {
  if (payment.captured_at) return true

  const amount = toNumberAmount(payment.amount)
  const capturedAmount = (payment.captures ?? []).reduce((sum, capture) => {
    return sum + toNumberAmount(capture.raw_amount ?? capture.amount ?? 0)
  }, 0)

  return amount > 0 && capturedAmount >= amount
}

const findPaymentForSession = async (
  payment: IPaymentModuleService,
  paymentCollectionId: string,
  paymentSessionId: string
): Promise<PaymentForCapture | null> => {
  const payments = await payment.listPayments(
    { payment_collection_id: paymentCollectionId } as never,
    { relations: ["payment_session", "captures"], take: 20 } as never
  )

  const matched = payments.find((candidate) => {
    const session = (candidate as PaymentForCapture).payment_session
    return session?.id === paymentSessionId
  })

  return matched ? matched as PaymentForCapture : null
}

const captureOrderPaymentIfNeeded = async (input: {
  container: MedusaContainer
  payment: IPaymentModuleService
  paymentCollectionId: string
  paymentSessionId: string
  amount: number
}): Promise<PaymentForCapture> => {
  const existingPayment = await findPaymentForSession(input.payment, input.paymentCollectionId, input.paymentSessionId)
  if (!existingPayment) {
    throw new Error("Payment was not found for the verified Jibimo transaction")
  }
  if (isPaymentCaptured(existingPayment)) return existingPayment

  const { result } = await capturePaymentWorkflow(input.container).run({
    input: {
      payment_id: existingPayment.id,
      amount: input.amount,
    },
  })

  return result as PaymentForCapture
}

const completeVerifiedJibimoPaymentUnderLock = async (container: MedusaContainer, verification: GatewayVerificationResult): Promise<JibimoCompletionResult> => {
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
      "email",
      "items.id",
      "customer.id",
      "shipping_address.id",
      "shipping_methods.id",
      "payment_collection.id",
      "payment_collection.amount",
      "payment_collection.currency_code",
      "payment_collection.payment_sessions.id",
      "payment_collection.payment_sessions.amount",
      "payment_collection.payment_sessions.currency_code",
      "payment_collection.payment_sessions.provider_id",
      "payment_collection.payment_sessions.status",
      "payment_collection.payment_sessions.data",
    ],
    filters: { id: verification.cartId },
  })

  const cart = data[0] as Record<string, any> | undefined
  if (!cart) throw new Error("Cart was not found")
  if (!Array.isArray(cart.items) || cart.items.length === 0) throw new Error("Cart has no items")
  if (!cart.shipping_address) throw new Error("Cart is missing a shipping address")
  if (!Array.isArray(cart.shipping_methods) || cart.shipping_methods.length === 0) throw new Error("Cart is missing a shipping method")
  if (verification.customerId && cart.customer?.id && cart.customer.id !== verification.customerId) throw new Error("Payment customer mismatch")

  const collection = cart.payment_collection as Record<string, any> | undefined
  if (!collection?.id) throw new Error("Cart is missing a payment collection")
  if (verification.paymentCollectionId && collection.id !== verification.paymentCollectionId) throw new Error("Payment collection mismatch")
  if (collection.currency_code && collection.currency_code !== verification.currencyCode) throw new Error("Payment currency mismatch")
  if (!sameAmount(collection.amount ?? cart.total, verification.amount)) throw new Error("Payment amount mismatch")

  const sessions = Array.isArray(collection.payment_sessions) ? collection.payment_sessions : []
  const session = sessions.find((candidate: Record<string, any>) => candidate.id === verification.paymentSessionId)
  if (!session?.id || session.provider_id !== "pp_jibimo_jibimo" || sessions.length !== 1) {
    throw new Error("Active payment session did not match the verified Jibimo transaction")
  }
  if (session.currency_code && session.currency_code !== verification.currencyCode) throw new Error("Payment session currency mismatch")
  if (!sameAmount(session.amount ?? verification.amount, verification.amount)) throw new Error("Payment session amount mismatch")

  const payment = container.resolve<IPaymentModuleService>(Modules.PAYMENT)
  const now = new Date().toISOString()
  await payment.updatePaymentSession({
    id: session.id,
    currency_code: session.currency_code,
    amount: session.amount,
    data: {
      ...(session.data ?? {}),
      verified_at: now,
      verify_status: "success",
      reference_id: verification.providerReference,
      tracking_id: verification.transactionId,
      provider_reference: verification.providerReference,
      transaction_status: "verified",
      capture_handled_by: "medusa_payment_lifecycle",
      updated_at: now,
    },
  })

  if (cart.completed_at) {
    const orderId = await findOrderIdForCart(query, verification.cartId)
    await captureOrderPaymentIfNeeded({
      container,
      payment,
      paymentCollectionId: collection.id,
      paymentSessionId: session.id,
      amount: verification.amount,
    })
    return { orderId, order: null, alreadyCompleted: true }
  }

  const { errors, result } = await completeCartWorkflow(container).run({
    input: { id: verification.cartId },
    throwOnError: false,
  })
  if (errors?.[0]) {
    throw new Error(getWorkflowErrorMessage(errors[0]))
  }

  const orderId = getOrderId(result) ?? await findOrderIdForCart(query, verification.cartId)
  await captureOrderPaymentIfNeeded({
    container,
    payment,
    paymentCollectionId: collection.id,
    paymentSessionId: session.id,
    amount: verification.amount,
  })
  return { orderId, order: result, alreadyCompleted: false }
}

export const completeVerifiedJibimoPayment = (
  container: MedusaContainer,
  verification: GatewayVerificationResult,
): Promise<JibimoCompletionResult> => withCartAdmission(container, verification.cartId, async () => {
  if (await checkoutAdmissions(container).activeForCart(verification.cartId)) throw paymentInProgress()
  return await completeVerifiedJibimoPaymentUnderLock(container, verification)
})
