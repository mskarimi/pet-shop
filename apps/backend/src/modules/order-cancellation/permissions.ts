import type { MedusaContainer } from "@medusajs/framework/types"
import { WILDCARD } from "@medusajs/framework/utils"

import {
  ORDER_CANCELLATION_SEP_OPERATION,
  ORDER_CANCELLATION_SEP_RESOURCE,
} from "../../policies/order-cancellation-sep"
import { loadActorRbacPolicies, type PolicyLike } from "../wallet-top-up/resolution-permissions"

export const ORDER_CANCELLATION_SEP_PERMISSION_MESSAGE =
  "Both order read (order:read) and SEP order cancellation (order_cancellation_sep:cancel_to_wallet) permissions are required."

export type OrderCancellationSepPermissions = {
  can_read_order: boolean
  can_cancel_sep_order: boolean
  allowed: boolean
}

export function evaluateOrderCancellationSepPolicies(
  policies: PolicyLike[],
): OrderCancellationSepPermissions {
  const isSuperAdmin = policies.some(
    (policy) => policy?.resource === WILDCARD && policy?.operation === WILDCARD,
  )
  const can_read_order =
    isSuperAdmin ||
    policies.some(
      (policy) =>
        (policy?.resource === "order" || policy?.resource === WILDCARD) &&
        (policy?.operation === "read" || policy?.operation === WILDCARD),
    )
  const can_cancel_sep_order =
    isSuperAdmin ||
    policies.some(
      (policy) =>
        (policy?.resource === ORDER_CANCELLATION_SEP_RESOURCE ||
          policy?.resource === WILDCARD) &&
        (policy?.operation === ORDER_CANCELLATION_SEP_OPERATION ||
          policy?.operation === WILDCARD),
    )

  return {
    can_read_order,
    can_cancel_sep_order,
    allowed: can_read_order && can_cancel_sep_order,
  }
}

export async function resolveOrderCancellationSepPermissions(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<OrderCancellationSepPermissions> {
  const policies = await loadActorRbacPolicies(container, actorId, actorType)
  if (!policies?.length) {
    return { can_read_order: false, can_cancel_sep_order: false, allowed: false }
  }
  return evaluateOrderCancellationSepPolicies(policies)
}
