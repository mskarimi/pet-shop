import type { MedusaContainer } from "@medusajs/framework/types"
import { checkoutAdmissions } from "../cart/admission"
import { isSepFollowUpTerminalUnpaid, readSepFollowUpState } from "./sep-follow-up-state"

type OrderRecord = {
  id?: string
  payment_status?: string | null
  metadata?: Record<string, unknown> | null
} & Record<string, unknown>

export function hasSepUnpaidOutcomeMetadata(order: OrderRecord | null | undefined): boolean {
  const outcome = order?.metadata?.sep_payment_outcome
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome)) return false
  return (outcome as { status?: unknown }).status === "unpaid"
}

export async function applySepUnpaidPaymentStatus<T extends OrderRecord>(
  container: MedusaContainer,
  orders: T[],
): Promise<T[]> {
  const ids = Array.from(
    new Set(
      orders
        .map((order) => order?.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  )
  if (!ids.length) return orders

  const admissions = checkoutAdmissions(container)
  const attempts = await admissions.listCheckoutAdmissions({
    order_id: ids,
    method: "sep",
    status: "applied",
  })

  const unpaidByOrderId = new Map<
    string,
    {
      attempt_id: string
      gateway_transaction_id: string | null
      decided_at: string | null
      sequence: string | null
      cycle: number | null
    }
  >()
  for (const attempt of attempts) {
    if (!attempt.order_id) continue
    const control = readSepFollowUpState(attempt.follow_up_control)
    if (isSepFollowUpTerminalUnpaid(control) && "terminal_unpaid" in control) {
      unpaidByOrderId.set(attempt.order_id, {
        attempt_id: attempt.id,
        gateway_transaction_id: attempt.gateway_transaction_id,
        decided_at: control.terminal_unpaid?.decided_at ?? null,
        sequence: control.terminal_unpaid?.sequence ?? null,
        cycle: control.terminal_unpaid?.cycle ?? null,
      })
    }
  }

  return orders.map((order) => {
    const unpaidAttempt = order.id ? unpaidByOrderId.get(order.id) : undefined
    const isUnpaid = Boolean(unpaidAttempt) || hasSepUnpaidOutcomeMetadata(order)
    if (!isUnpaid) return order

    const existingMeta =
      order.metadata && typeof order.metadata === "object" && !Array.isArray(order.metadata)
        ? order.metadata
        : undefined
    const nextMeta =
      unpaidAttempt && !hasSepUnpaidOutcomeMetadata(order) && existingMeta !== undefined
        ? {
            ...existingMeta,
            sep_payment_outcome: {
              status: "unpaid",
              reason: "post_verification_inquiry_failed",
              attempt_id: unpaidAttempt.attempt_id,
              gateway_transaction_id: unpaidAttempt.gateway_transaction_id,
              decided_at: unpaidAttempt.decided_at,
              sequence: unpaidAttempt.sequence,
              cycle: unpaidAttempt.cycle,
              gateway_refund_initiated: false,
              wallet_credit_issued: false,
            },
          }
        : order.metadata

    return {
      ...order,
      payment_status: "not_paid",
      ...(nextMeta !== undefined ? { metadata: nextMeta } : {}),
    }
  })
}

export function withOrderPaymentProjection<Req extends { scope: MedusaContainer }, Res extends { json: (body: any) => any; status: (code: number) => any }>(
  handle: (req: Req, res: Res) => Promise<void>,
  mode: "single" | "list",
) {
  return async (req: Req, res: Res) => {
    let capturedBody: unknown
    let hasBody = false
    const originalJson = res.json.bind(res)
    const proxyRes = Object.assign(Object.create(Object.getPrototypeOf(res)), res, {
      json: (body: unknown) => {
        capturedBody = body
        hasBody = true
        return proxyRes
      },
      status: (code: number) => {
        res.status(code)
        return proxyRes
      },
    }) as Res

    await handle(req, proxyRes)
    if (!hasBody || !capturedBody || typeof capturedBody !== "object") {
      if (hasBody) originalJson(capturedBody)
      return
    }

    if (mode === "single") {
      const payload = capturedBody as { order?: OrderRecord }
      if (payload.order) {
        const [projected] = await applySepUnpaidPaymentStatus(req.scope, [payload.order])
        originalJson({ ...payload, order: projected })
        return
      }
    } else {
      const payload = capturedBody as { orders?: OrderRecord[] }
      if (Array.isArray(payload.orders)) {
        const projected = await applySepUnpaidPaymentStatus(req.scope, payload.orders)
        originalJson({ ...payload, orders: projected })
        return
      }
    }

    originalJson(capturedBody)
  }
}
