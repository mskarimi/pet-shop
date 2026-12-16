import type { MedusaContainer } from "@medusajs/framework/types"
import { WILDCARD } from "@medusajs/framework/utils"

import {
  WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
} from "../../policies/wallet-top-up-adjustment"
import { loadActorRbacPolicies, type PolicyLike } from "./resolution-permissions"

export const WALLET_ADJUSTMENT_PERMISSION_MESSAGE =
  "Wallet discrepancy adjustment permission (wallet_top_up_adjustment:review_and_adjust) is required to open or resolve wallet discrepancy reviews."

export type WalletTopUpAdjustmentPermissions = {
  can_adjust: boolean
}

export function evaluateWalletTopUpAdjustmentPolicies(
  policies: PolicyLike[],
): WalletTopUpAdjustmentPermissions {
  const isSuperAdmin = policies.some(
    (policy) => policy?.resource === WILDCARD && policy?.operation === WILDCARD,
  )
  const hasAdjustment = policies.some(
    (policy) =>
      (policy?.resource === WALLET_TOP_UP_ADJUSTMENT_RESOURCE || policy?.resource === WILDCARD) &&
      (policy?.operation === WALLET_TOP_UP_ADJUSTMENT_OPERATION || policy?.operation === WILDCARD),
  )

  return {
    can_adjust: isSuperAdmin || hasAdjustment,
  }
}

export async function resolveWalletTopUpAdjustmentPermissions(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<WalletTopUpAdjustmentPermissions> {
  const policies = await loadActorRbacPolicies(container, actorId, actorType)
  if (!policies?.length) {
    return { can_adjust: false }
  }
  return evaluateWalletTopUpAdjustmentPolicies(policies)
}
