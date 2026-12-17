import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError, Modules } from "@medusajs/framework/utils"
import { checkoutAdmissions } from "../cart/admission"
import { classifySepCapture, SEP_PROVIDER_ID } from "../../modules/payment-sep/capture-state"
import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { resolveOrderAuthoritativePaymentSource } from "../order-cancellation/payment-source"

import type { ShipmentHold } from "./sep-shipment-contract"
import {
  hasThreeQualifyingFailures,
  isSepFollowUpTerminalUnpaid,
  isTwoCheckFollowUpState,
  nextTwoCheckDueAt,
  qualifiesForApproval,
  readSepFollowUpState,
  SEP_TWO_CHECK_MIN_SPACING_MS,
} from "./sep-follow-up-state"

export type OrderOperation = "cancel" | "fulfill" | "ship" | "standalone"

export function withOrderSettlement<T>(container: MedusaContainer, orderId: string, run: () => Promise<T>) {
  return container.resolve(Modules.LOCKING).execute(`order-settlement:${orderId}`, run, { timeout: 30 })
}

function isMatchingPaidInquiryObservation(
  observation: Record<string, unknown> | null | undefined,
  expected: { trx: string; amount: number; terminal: string | null; nowMs: number },
): boolean {
  if (!observation) return false
  const observedAt = Date.parse(typeof observation.observed_at === "string" ? observation.observed_at : "")
  return (
    Number.isFinite(observedAt) &&
    observedAt <= expected.nowMs &&
    observation.http_status === 200 &&
    observation.status === 1 &&
    (observation.state === 100 || observation.state === 101) &&
    observation.trx === expected.trx &&
    observation.amount === expected.amount &&
    (observation.terminal === null || observation.terminal === expected.terminal)
  )
}

export async function orderShipmentDecision(container: MedusaContainer, orderId: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    filters: { id: orderId },
    fields: [
      "id",
      "status",
      "currency_code",
      "total",
      "payment_collections.id",
      "payment_collections.payments.provider_id",
      "payment_collections.payment_sessions.provider_id",
      "transactions.reference",
      "transactions.reference_id",
      "transactions.amount",
      "transactions.currency_code",
    ],
  })
  const order = data[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  const admissions = checkoutAdmissions(container)
  const [attempt, other] = await admissions.listCheckoutAdmissions(
    {
      order_id: orderId,
      method: "sep",
      status: "applied",
    },
    { take: 2 },
  )
  const { data: links } = await query.graph({
    entity: "order_cart",
    filters: { order_id: orderId },
    fields: ["cart_id"],
  })
  const cartId = links[0]?.cart_id
  const admission = cartId ? await admissions.activeForCart(cartId) : null
  const sep =
    Boolean(attempt) ||
    admission?.method === "sep" ||
    order.payment_collections?.some(
      (collection) =>
        collection?.payments?.some((payment) => payment?.provider_id === SEP_PROVIDER_ID) ||
        collection?.payment_sessions?.some((session) => session?.provider_id === SEP_PROVIDER_ID),
    )
  const evidence = attempt?.gateway_evidence
  const inquiry =
    evidence?.operation === "inquire"
      ? {
          observed_at: typeof evidence.observed_at === "string" ? evidence.observed_at : null,
          state: typeof evidence.state === "number" ? evidence.state : null,
          http_status: typeof evidence.http_status === "number" ? evidence.http_status : null,
          outcome: typeof evidence.outcome === "string" ? evidence.outcome : null,
        }
      : null
  const decision = (
    reason: ShipmentHold | null,
    remaining = new Map<string, BigNumberInput>(),
    basis: "inquiry" | "manual_approval" | null = null,
    manualApprovalAvailable = false,
  ) => ({ reason, sep: Boolean(sep), attempt, inquiry, remaining, basis, manualApprovalAvailable })

  const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
  const [audit] = await cancellations.listOrderCancellations(
    {
      order_id: orderId,
      status: ["pending", "failed", "completed"],
    },
    { take: 1 },
  )
  if (audit) return decision("settlement")
  if (order.status === "canceled") return decision("canceled")
  if (!sep) return decision(null)
  if (
    order.currency_code !== "irr" ||
    other ||
    !attempt?.payment_collection_id ||
    !attempt.payment_session_id ||
    !cartId ||
    attempt.cart_id !== cartId ||
    !attempt.follow_up_due_at ||
    order.payment_collections?.length !== 1 ||
    order.payment_collections[0]?.id !== attempt.payment_collection_id
  ) {
    return decision("missing_evidence")
  }
  const amount = MathBN.convert(attempt.amount ?? 0).toNumber()
  const control = readSepFollowUpState(attempt.follow_up_control)
  if (isSepFollowUpTerminalUnpaid(control)) return decision("canceled")
  if (attempt.gateway_disputed_at || control.financial_review || order.total == null || !MathBN.eq(order.total, amount)) {
    return decision("review")
  }

  const now = new Date()
  if (!isTwoCheckFollowUpState(control) && attempt.follow_up_due_at > now) {
    return decision("follow_up_not_due")
  }

  const collection = await container.resolve(Modules.PAYMENT).retrievePaymentCollection(attempt.payment_collection_id, {
    relations: ["payments", "payments.payment_session", "payments.captures", "payments.captures.payment", "payments.refunds"],
  })
  const capture = classifySepCapture(collection.payments ?? [], {
    collectionId: attempt.payment_collection_id,
    sessionId: attempt.payment_session_id,
    amount,
  })
  const accounting = order.transactions?.filter((transaction) => transaction?.reference === "capture") ?? []
  if (
    !attempt.verified_at ||
    !attempt.gateway_transaction_id ||
    !MathBN.eq(attempt.verified_amount ?? 0, amount) ||
    capture.state !== "captured" ||
    !capture.capture.id ||
    capture.payment.id !== attempt.payment_id ||
    collection.payments?.some((payment) => payment.refunds?.length) ||
    accounting.length !== 1 ||
    accounting[0]?.reference_id !== capture.capture.id ||
    accounting[0]?.currency_code !== "irr" ||
    !MathBN.eq(accounting[0].amount, amount)
  ) {
    return decision("missing_evidence")
  }

  const {
    data: [dispatch],
  } = await query.graph({
    entity: "order",
    filters: { id: orderId },
    fields: ["id", "items.*", "fulfillments.id", "fulfillments.shipped_at", "fulfillments.canceled_at"],
  })
  const remaining = new Map<string, BigNumberInput>()
  for (const item of dispatch?.items ?? []) {
    if (!item) continue
    const quantity = MathBN.sub(item.quantity, item.detail?.fulfilled_quantity ?? 0)
    if (MathBN.gt(quantity, 0)) remaining.set(item.id, quantity)
  }
  const unshipped = dispatch?.fulfillments?.some((fulfillment) => fulfillment && !fulfillment.shipped_at && !fulfillment.canceled_at)
  if (!remaining.size && !unshipped) return decision("no_dispatchable_items")

  if (isTwoCheckFollowUpState(control)) {
    if (control.outcome === "permitted" && !control.uncertain && attempt.follow_up_passed_at && attempt.follow_up_passed_at <= now) {
      const matchingIds = control.matching_call_ids
      if (!matchingIds || matchingIds.length !== 2 || matchingIds[0] === matchingIds[1]) {
        return decision("missing_evidence")
      }
      const calls = await admissions.listSepGatewayCalls({
        id: matchingIds,
        attempt_id: attempt.id,
        operation: "inquire",
      })
      const cp1Call = calls.find((call) => call.id === matchingIds[0])
      const cp2Call = calls.find((call) => call.id === matchingIds[1])
      const cp1DueMs = Date.parse(control.checkpoints[0].due_at)
      const cp2DueMs = Date.parse(control.checkpoints[1].due_at)
      if (
        !cp1Call?.completed_at ||
        !cp2Call?.completed_at ||
        cp1Call.completed_at > now ||
        cp2Call.completed_at > now ||
        cp1Call.requested_at.getTime() < cp1DueMs ||
        cp2Call.requested_at.getTime() < cp2DueMs ||
        cp2Call.requested_at.getTime() < cp1Call.requested_at.getTime() + SEP_TWO_CHECK_MIN_SPACING_MS ||
        !isMatchingPaidInquiryObservation(cp1Call.observation, {
          trx: attempt.gateway_transaction_id,
          amount,
          terminal: attempt.gateway_expected_terminal,
          nowMs: now.getTime(),
        }) ||
        !isMatchingPaidInquiryObservation(cp2Call.observation, {
          trx: attempt.gateway_transaction_id,
          amount,
          terminal: attempt.gateway_expected_terminal,
          nowMs: now.getTime(),
        })
      ) {
        return decision("missing_evidence")
      }
      return decision(null, remaining, "inquiry", false)
    }

    if (control.active) return decision("inquiry_pending")
    const dueAt = nextTwoCheckDueAt(control)
    if (dueAt && dueAt > now) return decision("follow_up_not_due")
    return decision("inquiry_pending")
  }

  // Legacy 24-hour schedule
  if (control.active || control.operator) return decision("inquiry_pending")
  if (!control.uncertain && attempt.follow_up_passed_at && attempt.follow_up_passed_at >= attempt.follow_up_due_at && attempt.follow_up_passed_at <= now) {
    const [matching] = control.matching_call_id
      ? await admissions.listSepGatewayCalls(
          {
            id: control.matching_call_id,
            attempt_id: attempt.id,
            operation: "inquire",
          },
          { take: 1 },
        )
      : []
    const observation = matching?.observation ?? (!attempt.follow_up_control && inquiry ? evidence : null)
    const observedAt = Date.parse(typeof observation?.observed_at === "string" ? observation.observed_at : "")
    if (
      observation &&
      Number.isFinite(observedAt) &&
      observedAt >= attempt.follow_up_due_at.getTime() &&
      observedAt <= now.getTime() &&
      observation.http_status === 200 &&
      observation.status === 1 &&
      (observation.state === 100 || observation.state === 101) &&
      observation.trx === attempt.gateway_transaction_id &&
      observation.amount === amount &&
      (observation.terminal === null || observation.terminal === attempt.gateway_expected_terminal)
    ) {
      return decision(null, remaining, "inquiry")
    }
    return decision("missing_evidence")
  }
  let allQualifying = hasThreeQualifyingFailures(control)
  if (allQualifying) {
    const calls = await admissions.listSepGatewayCalls({
      id: control.automatic.map(({ call_id }) => call_id),
      attempt_id: attempt.id,
      operation: "inquire",
    })
    allQualifying =
      calls.length === control.automatic.length &&
      control.automatic.every(({ call_id, result }) =>
        calls.some(
          (call) =>
            call.id === call_id &&
            call.completed_at &&
            call.requested_at >= attempt.follow_up_due_at! &&
            call.observation?.outcome === result &&
            qualifiesForApproval(result),
        ),
      )
  }
  if (allQualifying && attempt.manual_shipment_approved_at) {
    const approval = attempt.operator_evidence?.manual_shipment_approval
    if (
      approval &&
      typeof approval === "object" &&
      "attempt_id" in approval &&
      approval.attempt_id === attempt.id &&
      "order_id" in approval &&
      approval.order_id === orderId &&
      "payment_id" in approval &&
      approval.payment_id === attempt.payment_id &&
      "trx" in approval &&
      approval.trx === attempt.gateway_transaction_id &&
      "amount" in approval &&
      approval.amount === amount &&
      "inquiry_call_ids" in approval &&
      Array.isArray(approval.inquiry_call_ids) &&
      approval.inquiry_call_ids.length === control.automatic.length &&
      control.automatic.every(({ call_id }, index) => approval.inquiry_call_ids instanceof Array && approval.inquiry_call_ids[index] === call_id)
    ) {
      return decision(null, remaining, "manual_approval")
    }
    return decision("missing_evidence")
  }
  if (allQualifying) return decision("inquiry_unavailable", remaining, null, true)
  return decision(control.closed ? "inquiry_insufficient" : "inquiry_pending")
}

export async function withOrderOperation<T>(
  container: MedusaContainer,
  orderId: string,
  operation: OrderOperation,
  run: (sep: boolean) => Promise<T>,
  items?: { id: string; quantity: BigNumberInput }[],
): Promise<T> {
  return withOrderSettlement(container, orderId, async () => {
    const { sep, reason, remaining } = await orderShipmentDecision(container, orderId)
    if (sep && operation === "standalone") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "ارسال سفارش سپ باید از مسیر همان سفارش انجام شود.")
    }
    if (sep && operation === "cancel") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "لغو سفارش سپ باید از مسیر تسویه کیف پول انجام شود.")
    }
    if (reason === "settlement") {
      throw new MedusaError(MedusaError.Types.CONFLICT, "سفارش در انتظار تعیین نتیجه تسویه است.")
    }
    if (!sep && operation === "cancel") {
      const paymentSource = await resolveOrderAuthoritativePaymentSource(container, orderId)
      if (paymentSource === "store_credit") {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "لغو سفارش پرداخت‌شده با کیف پول باید از مسیر تسویه کیف پول انجام شود.",
        )
      }
    }
    if (reason && operation !== "cancel") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "ارسال سفارش هنوز مجاز نیست.")
    }
    if (sep && operation === "fulfill") {
      const seen = new Set<string>()
      if (
        !items?.length ||
        items.some(({ id, quantity }) => {
          const invalid = seen.has(id) || !MathBN.gt(quantity, 0) || MathBN.gt(quantity, remaining.get(id) ?? 0)
          seen.add(id)
          return invalid
        })
      ) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "Fulfillment items exceed the remaining order quantities.")
      }
    }
    return run(sep)
  })
}
