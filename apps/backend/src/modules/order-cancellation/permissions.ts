import type { MedusaContainer } from "@medusajs/framework/types"
import { WILDCARD } from "@medusajs/framework/utils"

import {
  ORDER_CANCELLATION_SEP_OPERATION,
  ORDER_CANCELLATION_SEP_RESOURCE,
} from "../../policies/order-cancellation-sep"
import {
  ORDER_CANCELLATION_WALLET_OPERATION,
  ORDER_CANCELLATION_WALLET_RESOURCE,
} from "../../policies/order-cancellation-wallet"
import { loadActorRbacPolicies, type PolicyLike } from "../wallet-top-up/resolution-permissions"

export const ORDER_READ_PERMISSION_MESSAGE =
  "Order read (order:read) permission is required."

export const ORDER_CANCELLATION_SEP_PERMISSION_MESSAGE =
  "Both order read (order:read) and SEP order cancellation (order_cancellation_sep:cancel_to_wallet) permissions are required."

export const ORDER_CANCELLATION_WALLET_PERMISSION_MESSAGE =
  "Both order read (order:read) and wallet-paid order cancellation (order_cancellation_wallet:cancel_to_wallet) permissions are required."

export type OrderCancellationSepPermissions = {
  can_read_order: boolean
  can_cancel_sep_order: boolean
  allowed: boolean
}

export type OrderCancellationWalletPermissions = {
  can_read_order: boolean
  can_cancel_wallet_order: boolean
  allowed: boolean
}

export type AdminOrderCancellationPermissions = {
  can_read_order: boolean
  can_cancel_sep_order: boolean
  can_cancel_wallet_order: boolean
}

function isSuperAdminPolicy(policies: PolicyLike[]): boolean {
  return policies.some(
    (policy) => policy?.resource === WILDCARD && policy?.operation === WILDCARD,
  )
}

export function hasOrderReadPolicy(policies: PolicyLike[]): boolean {
  return (
    isSuperAdminPolicy(policies) ||
    policies.some(
      (policy) =>
        (policy?.resource === "order" || policy?.resource === WILDCARD) &&
        (policy?.operation === "read" || policy?.operation === WILDCARD),
    )
  )
}

export function evaluateOrderReadPolicy(policies: PolicyLike[]): boolean {
  return hasOrderReadPolicy(policies)
}

export async function resolveOrderReadPermission(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<boolean> {
  const policies = await loadActorRbacPolicies(container, actorId, actorType)
  if (!policies?.length) {
    return false
  }
  return evaluateOrderReadPolicy(policies)
}

export function evaluateOrderCancellationSepPolicies(
  policies: PolicyLike[],
): OrderCancellationSepPermissions {
  const isSuperAdmin = isSuperAdminPolicy(policies)
  const can_read_order = hasOrderReadPolicy(policies)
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

export function evaluateOrderCancellationWalletPolicies(
  policies: PolicyLike[],
): OrderCancellationWalletPermissions {
  const isSuperAdmin = isSuperAdminPolicy(policies)
  const can_read_order = hasOrderReadPolicy(policies)
  const can_cancel_wallet_order =
    isSuperAdmin ||
    policies.some(
      (policy) =>
        (policy?.resource === ORDER_CANCELLATION_WALLET_RESOURCE ||
          policy?.resource === WILDCARD) &&
        (policy?.operation === ORDER_CANCELLATION_WALLET_OPERATION ||
          policy?.operation === WILDCARD),
    )

  return {
    can_read_order,
    can_cancel_wallet_order,
    allowed: can_read_order && can_cancel_wallet_order,
  }
}

export function evaluateAdminOrderCancellationPolicies(
  policies: PolicyLike[],
): AdminOrderCancellationPermissions {
  const sep = evaluateOrderCancellationSepPolicies(policies)
  const wallet = evaluateOrderCancellationWalletPolicies(policies)
  return {
    can_read_order: sep.can_read_order,
    can_cancel_sep_order: sep.can_cancel_sep_order,
    can_cancel_wallet_order: wallet.can_cancel_wallet_order,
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

export async function resolveOrderCancellationWalletPermissions(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<OrderCancellationWalletPermissions> {
  const policies = await loadActorRbacPolicies(container, actorId, actorType)
  if (!policies?.length) {
    return { can_read_order: false, can_cancel_wallet_order: false, allowed: false }
  }
  return evaluateOrderCancellationWalletPolicies(policies)
}

export async function resolveAdminOrderCancellationPermissions(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<AdminOrderCancellationPermissions> {
  const policies = await loadActorRbacPolicies(container, actorId, actorType)
  if (!policies?.length) {
    return {
      can_read_order: false,
      can_cancel_sep_order: false,
      can_cancel_wallet_order: false,
    }
  }
  return evaluateAdminOrderCancellationPolicies(policies)
}
