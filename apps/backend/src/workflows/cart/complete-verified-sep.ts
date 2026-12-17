import type { CreateOrderTransactionDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, Modules } from "@medusajs/framework/utils"
import { addOrderTransactionStep, capturePaymentWorkflow, completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { classifySepCapture, SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { checkoutAdmissions, checkoutOwner, paymentInProgress } from "./admission"
import { settleUnappliedSep } from "./settle-unapplied-sep"
import { loadSepCart, matchesPurchaseSnapshot } from "./sep-purchase"
import { isTwoCheckFollowUpState, nextTwoCheckDueAt, readSepFollowUpState } from "../order/sep-follow-up-state"

const recoverSepAccounting = createWorkflow("recover-sep-accounting", (input: CreateOrderTransactionDTO) =>
  new WorkflowResponse(addOrderTransactionStep(input)),
)

const completeVerifiedSepStep = createStep("complete-verified-sep-step", async ({ attempt_id }: { attempt_id: string }, { container }) => {
  const locking = container.resolve(Modules.LOCKING)
  return await locking.execute(`sep-attempt:${attempt_id}`, async () => {
    const admissions = checkoutAdmissions(container)
    const attempt = await admissions.retrieveCheckoutAdmission(attempt_id)
    if (attempt.wallet_credit_transaction_id) {
      return new StepResponse({ status: "wallet_credited", order_id: null })
    }
    if (attempt.status === "applied" || attempt.status === "review") {
      return new StepResponse({ status: attempt.status, order_id: attempt.order_id })
    }
    const amount = MathBN.convert(attempt.amount ?? 0).toNumber()
    const collectionId = attempt.payment_collection_id
    const sessionId = attempt.payment_session_id
    if (
      !attempt.active || attempt.method !== "sep" || attempt.status !== "verified"
      || attempt.gateway_disputed_at || attempt.local_recovery_held
      || !attempt.verified_at || !attempt.gateway_transaction_id || !attempt.verified_amount
      || attempt.currency_code !== "irr" || !Number.isSafeInteger(amount) || amount <= 0
      || !MathBN.eq(attempt.verified_amount, amount) || !collectionId || !sessionId
    ) throw paymentInProgress()

    const review = async (orderId?: string | null) => {
      await admissions.updateCheckoutAdmissions({ id: attempt.id, status: "review", order_id: orderId ?? attempt.order_id })
      return new StepResponse({ status: "review", order_id: orderId ?? attempt.order_id })
    }
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const orderForCart = async () => {
      const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: attempt.cart_id } })
      return data[0]?.order_id as string | undefined
    }
    const cart = await loadSepCart(container, attempt.cart_id)
    let orderId = await orderForCart()
    const sessions = cart?.payment_collection?.payment_sessions ?? []
    const [session] = sessions
    const settle = async () => {
      if (await settleUnappliedSep(container, attempt, orderId)) {
        return new StepResponse({ status: "wallet_credited", order_id: null })
      }
      return review(orderId)
    }
    if (attempt.wallet_account_id) return settle()
    if (cart && cart.customer_id === attempt.customer_id && !attempt.order_id && !attempt.payment_id &&
      (!cart.completed_at || orderId) &&
      (!matchesPurchaseSnapshot(cart, attempt.purchase_snapshot) || cart.payment_collection?.id !== collectionId ||
        !sessions.some((candidate) => candidate.id === sessionId))) return settle()
    if (
      !cart || cart.customer_id !== attempt.customer_id || cart.currency_code !== "irr"
      || cart.payment_collection?.id !== collectionId || !MathBN.eq(cart.total, amount)
      || !matchesPurchaseSnapshot(cart, attempt.purchase_snapshot)
      || sessions.length !== 1 || session?.id !== sessionId || session.provider_id !== SEP_PROVIDER_ID
      || session.currency_code !== "irr" || !MathBN.eq(session.amount, amount)
      || (attempt.order_id && attempt.order_id !== orderId)
    ) return await review(orderId)

    const owner = { id: attempt.id, method: "sep" } as const
    if (!orderId) {
      if (cart.completed_at) return await review()
      await checkoutOwner.run(owner, () => completeCartWorkflow(container).run({ input: { id: attempt.cart_id } }))
      orderId = await orderForCart()
    }
    if (!orderId) throw paymentInProgress()

    const { data: orders } = await query.graph({
      entity: "order",
      filters: { id: orderId },
      fields: ["id", "customer_id", "currency_code", "status", "payment_collections.id"],
    })
    const order = orders[0]
    if (
      !order || order.customer_id !== attempt.customer_id || order.currency_code !== "irr" || order.status === "canceled"
      || order.payment_collections?.length !== 1 || order.payment_collections[0]?.id !== collectionId
    ) return await review(orderId)

    const payments = container.resolve(Modules.PAYMENT)
    const captureState = async () => {
      const collection = await payments.retrievePaymentCollection(collectionId, {
        relations: ["payments", "payments.payment_session", "payments.captures", "payments.captures.payment"],
      })
      return classifySepCapture(collection.payments ?? [], { collectionId, sessionId, amount })
    }
    let state = await captureState()
    if (state.state === "review" || (attempt.payment_id && attempt.payment_id !== state.payment.id)) {
      return await review(orderId)
    }

    const orderCaptures = async () => {
      const { data } = await query.graph({
        entity: "order",
        filters: { id: orderId },
        fields: ["id", "transactions.reference", "transactions.reference_id", "transactions.amount", "transactions.currency_code"],
      })
      return data[0]?.transactions?.filter((transaction) => transaction?.reference === "capture") ?? []
    }
    const paymentId = state.payment.id
    await admissions.updateCheckoutAdmissions({ id: attempt.id, order_id: orderId, payment_id: paymentId })
    if (state.state === "uncaptured") {
      if ((await orderCaptures()).length) return await review(orderId)
      await checkoutOwner.run(owner, () => capturePaymentWorkflow(container).run({ input: { payment_id: paymentId, amount } }))
      state = await captureState()
    }
    if (state.state !== "captured" || state.payment.id !== paymentId) return await review(orderId)
    const captureId = state.capture.id
    if (!captureId) return await review(orderId)
    let transactions = await orderCaptures()
    if (!transactions.length) {
      await recoverSepAccounting(container).run({ input: {
        order_id: orderId, amount, currency_code: "irr", reference: "capture", reference_id: captureId,
      } })
      transactions = await orderCaptures()
    }
    const [transaction] = transactions
    if (transactions.length !== 1 || !transaction ||
      transaction.reference_id !== captureId || transaction.currency_code !== "irr" ||
      !MathBN.eq(transaction.amount, amount)) return await review(orderId)

    const followUpState = attempt.follow_up_control ? readSepFollowUpState(attempt.follow_up_control) : null
    const nextCheckAt = isTwoCheckFollowUpState(followUpState)
      ? nextTwoCheckDueAt(followUpState) ?? attempt.follow_up_due_at
      : attempt.follow_up_due_at
    await admissions.updateCheckoutAdmissions({
      id: attempt.id, status: "applied", active: false, next_check_at: nextCheckAt,
      ...(attempt.original_resolution ? {
        original_resolution: { ...attempt.original_resolution, order_id: orderId, capture_id: captureId },
      } : {}),
    })
    return new StepResponse({ status: "applied", order_id: orderId })
  }, { timeout: 30 })
})

export const completeVerifiedSepWorkflow = createWorkflow("complete-verified-sep", (input: { attempt_id: string }) => {
  return new WorkflowResponse(completeVerifiedSepStep(input))
})
