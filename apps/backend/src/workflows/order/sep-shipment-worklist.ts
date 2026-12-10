import type { MedusaContainer } from "@medusajs/framework/types"
import { checkoutAdmissions } from "../cart/admission"
import { orderShipmentDecision } from "./shipment-permission"
import type { SepShipmentWorklist } from "./sep-shipment-contract"

export async function listEligibleSepOrders(
  container: MedusaContainer, cursor?: string, limit = 20,
): Promise<SepShipmentWorklist> {
  const admissions = checkoutAdmissions(container)
  const orderIds: string[] = []
  let after = cursor
  // Historical fulfilled orders can appear in the candidate set. Keep each read bounded.
  for (let batch = 0; batch < 2; batch++) {
    const candidates = await admissions.listCheckoutAdmissions({
      method: "sep", status: "applied", order_id: { $ne: null },
      $or: [{ follow_up_passed_at: { $ne: null } }, { manual_shipment_approved_at: { $ne: null } }],
      gateway_disputed_at: null,
      ...(after ? { id: { $gt: after } } : {}),
    }, { take: 50, order: { id: "ASC" } })
    for (const { id, order_id } of candidates) {
      if (!order_id) continue
      const decision = await orderShipmentDecision(container, order_id)
      if (decision.sep && decision.reason === null) {
        if (orderIds.length === limit) return { order_ids: orderIds, next_cursor: after ?? null }
        orderIds.push(order_id)
      }
      after = id
    }
    if (candidates.length < 50) return { order_ids: orderIds, next_cursor: null }
  }
  return { order_ids: orderIds, next_cursor: after ?? null }
}
