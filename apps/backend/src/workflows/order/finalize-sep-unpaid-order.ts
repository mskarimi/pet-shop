import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, OrderWorkflowEvents } from "@medusajs/framework/utils"
import { createWorkflow, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  cancelOrdersStep,
  deleteReservationsByLineItemsStep,
  emitEventStep,
  updateOrdersStep,
} from "@medusajs/medusa/core-flows"

import { ORDER_CANCELLATION_MODULE } from "../../modules/order-cancellation"
import type OrderCancellationService from "../../modules/order-cancellation/service"
import { checkoutAdmissions } from "../cart/admission"
import { withSepAttempt } from "../cart/start-fixture-sep"
import { isTwoCheckFollowUpState, readSepFollowUpState, type TwoCheckFollowUpState } from "./sep-follow-up-state"
import { withOrderSettlement } from "./shipment-permission"

type CancelSepUnpaidOrderInput = {
  order_id: string
  should_cancel: boolean
  line_item_ids: string[]
  metadata: Record<string, unknown>
}

export const cancelSepUnpaidOrderWorkflow = createWorkflow(
  "cancel-sep-unpaid-order",
  (input: CancelSepUnpaidOrderInput) => {
    when(input, ({ should_cancel, line_item_ids }) => should_cancel && line_item_ids.length > 0).then(() => {
      deleteReservationsByLineItemsStep(input.line_item_ids)
    })
    when(input, ({ should_cancel }) => should_cancel).then(() => {
      cancelOrdersStep({ orderIds: [input.order_id] })
      emitEventStep({
        eventName: OrderWorkflowEvents.CANCELED,
        data: { id: input.order_id },
      })
    })
    updateOrdersStep({
      selector: { id: input.order_id },
      update: { metadata: input.metadata },
    })
    return new WorkflowResponse(void 0)
  },
)

function hasUnpaidOutcomeMetadata(metadata: Record<string, unknown> | null | undefined, attemptId: string): boolean {
  const outcome = metadata?.sep_payment_outcome
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) return false
  const record = outcome as Record<string, unknown>
  return record.status === "unpaid" && record.attempt_id === attemptId
}

export async function finalizeSepUnpaidOrderLocked(
  container: MedusaContainer,
  attemptId: string,
  orderId: string,
  now: Date,
): Promise<void> {
  const admissions = checkoutAdmissions(container)
  const attempt = await admissions.retrieveCheckoutAdmission(attemptId)
  if (attempt.method !== "sep" || attempt.status !== "applied" || attempt.order_id !== orderId) return

  const control = readSepFollowUpState(attempt.follow_up_control)
  if (!isTwoCheckFollowUpState(control) || control.outcome !== "terminal_unpaid" || !control.terminal_unpaid) {
    return
  }

  const terminal = control.terminal_unpaid
  if (terminal.order_canceled_at && terminal.status_updated_at) {
    if (attempt.next_check_at !== null) {
      await admissions.updateCheckoutAdmissions({ id: attemptId, next_check_at: null })
    }
    return
  }

  const cancellations = container.resolve<OrderCancellationService>(ORDER_CANCELLATION_MODULE)
  const [audit] = await cancellations.listOrderCancellations(
    { order_id: orderId, status: ["pending", "failed", "completed"] },
    { take: 1 },
  )
  if (audit) {
    const reviewedState: TwoCheckFollowUpState = {
      ...control,
      financial_review: control.financial_review ?? {
        call_id: terminal.second_call_id,
        at: now.toISOString(),
        order_id: orderId,
        gateway_transaction_id: attempt.gateway_transaction_id ?? "",
        cancellation_id: audit.id,
        cancellation_credit_transaction_id: audit.store_credit_transaction_id ?? null,
      },
    }
    await admissions.updateCheckoutAdmissions({
      id: attemptId,
      follow_up_control: reviewedState,
      next_check_at: null,
    })
    return
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    filters: { id: orderId },
    fields: ["id", "status", "canceled_at", "metadata", "items.id", "fulfillments.id", "fulfillments.canceled_at"],
  })
  const order = data[0]
  if (!order) return

  const hasActiveFulfillment = (order.fulfillments ?? []).some(
    (fulfillment) => fulfillment && !fulfillment.canceled_at,
  )
  if (hasActiveFulfillment) {
    const reviewedState: TwoCheckFollowUpState = {
      ...control,
      financial_review: control.financial_review ?? {
        call_id: terminal.second_call_id,
        at: now.toISOString(),
        order_id: orderId,
        gateway_transaction_id: attempt.gateway_transaction_id ?? "",
        cancellation_id: null,
        cancellation_credit_transaction_id: null,
      },
    }
    await admissions.updateCheckoutAdmissions({
      id: attemptId,
      follow_up_control: reviewedState,
      next_check_at: null,
    })
    return
  }

  const shouldCancel = order.status !== "canceled"
  const needsMetadata = !hasUnpaidOutcomeMetadata(order.metadata as Record<string, unknown> | null | undefined, attempt.id)
  const lineItemIds = (order.items ?? [])
    .map((item) => item?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0)

  const nextMetadata: Record<string, unknown> = {
    ...(order.metadata && typeof order.metadata === "object" ? order.metadata : {}),
    sep_payment_outcome: {
      status: "unpaid",
      reason: "post_verification_inquiry_failed",
      sequence: terminal.sequence,
      attempt_id: attempt.id,
      gateway_transaction_id: attempt.gateway_transaction_id,
      cycle: terminal.cycle,
      first_call_id: terminal.first_call_id,
      second_call_id: terminal.second_call_id,
      decided_at: terminal.decided_at,
      gateway_refund_initiated: false,
      wallet_credit_issued: false,
    },
  }

  try {
    if (shouldCancel || needsMetadata) {
      await cancelSepUnpaidOrderWorkflow(container).run({
        input: {
          order_id: orderId,
          should_cancel: shouldCancel,
          line_item_ids: lineItemIds,
          metadata: nextMetadata,
        },
      })
    }

    const { data: refreshed } = await query.graph({
      entity: "order",
      filters: { id: orderId },
      fields: ["id", "status", "metadata"],
    })
    const finalOrder = refreshed[0]
    if (!finalOrder || finalOrder.status !== "canceled" || !hasUnpaidOutcomeMetadata(finalOrder.metadata as Record<string, unknown> | null | undefined, attempt.id)) {
      throw new Error("SEP unpaid order cancellation state could not be verified.")
    }

    const finalizedState: TwoCheckFollowUpState = {
      ...control,
      terminal_unpaid: {
        ...terminal,
        order_canceled_at: terminal.order_canceled_at ?? now.toISOString(),
        status_updated_at: now.toISOString(),
        last_error: null,
      },
    }
    await admissions.updateCheckoutAdmissions({
      id: attemptId,
      follow_up_control: finalizedState,
      next_check_at: null,
    })
  } catch (error) {
    const rawMessage =
      error instanceof Error
        ? error.message
        : error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string"
          ? (error as { message: string }).message
          : "SEP unpaid finalization failed"
    const message = rawMessage.slice(0, 300)
    const retryAt = new Date(now.getTime() + 15_000)
    const { data: currentOrderRows } = await query.graph({
      entity: "order",
      filters: { id: orderId },
      fields: ["id", "status", "metadata"],
    }).catch(() => ({ data: [] as Array<{ id: string; status?: string; metadata?: Record<string, unknown> | null }> }))
    const currentOrder = currentOrderRows[0]
    const orderCanceledAt =
      currentOrder?.status === "canceled" ? (terminal.order_canceled_at ?? now.toISOString()) : terminal.order_canceled_at
    const statusUpdatedAt =
      currentOrder && hasUnpaidOutcomeMetadata(currentOrder.metadata as Record<string, unknown> | null | undefined, attempt.id)
        ? (terminal.status_updated_at ?? now.toISOString())
        : terminal.status_updated_at

    await admissions.updateCheckoutAdmissions({
      id: attemptId,
      follow_up_control: {
        ...control,
        terminal_unpaid: {
          ...terminal,
          order_canceled_at: orderCanceledAt,
          status_updated_at: statusUpdatedAt,
          last_error: message,
        },
      },
      next_check_at: retryAt,
    }).catch(() => undefined)

    throw error instanceof Error ? error : new Error(message)
  }
}

export async function finalizeSepUnpaidOrder(
  container: MedusaContainer,
  attemptId: string,
  orderId: string,
  now: Date = new Date(),
): Promise<void> {
  await withSepAttempt(container, attemptId, () =>
    withOrderSettlement(container, orderId, () =>
      finalizeSepUnpaidOrderLocked(container, attemptId, orderId, now),
    ),
  )
}
