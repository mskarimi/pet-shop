import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, WILDCARD } from "@medusajs/framework/utils"

import {
  WALLET_TOP_UP_RESOLUTION_OPERATION,
  WALLET_TOP_UP_RESOLUTION_RESOURCE,
} from "../../policies/wallet-top-up-resolution"

export const WALLET_RESOLUTION_PERMISSION_MESSAGE =
  "Wallet top-up original resolution permission (wallet_top_up_resolution:recheck_and_mark_unpaid) is required to recheck the gateway or mark unpaid attempts."

export const WALLET_APPROVE_PERMISSION_MESSAGE =
  "Super Admin permission is required to approve an original SEP wallet top-up."

export type WalletTopUpResolutionPermissions = {
  can_recheck_and_mark_unpaid: boolean
  can_approve: boolean
}

export type PolicyLike = {
  resource?: string | null
  operation?: string | null
}

type FeatureFlagRouterLike = {
  isFeatureEnabled: (flag: string) => boolean
}

export async function loadActorRbacPolicies(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<PolicyLike[] | null> {
  if (!actorId || actorType !== "user") {
    return null
  }

  const ffRouter = container.resolve<FeatureFlagRouterLike>(
    ContainerRegistrationKeys.FEATURE_FLAG_ROUTER,
  )
  if (!ffRouter.isFeatureEnabled("rbac")) {
    return null
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: users } = await query.graph({
    entity: "user",
    fields: ["id", "rbac_roles.id"],
    filters: { id: actorId },
  })

  const roleIds = (users?.[0]?.rbac_roles ?? [])
    .map((role: { id?: string } | null) => role?.id)
    .filter((id): id is string => Boolean(id))

  if (!roleIds.length) {
    return []
  }

  const { data: roles } = await query.graph({
    entity: "rbac_role",
    fields: ["id", "policies.resource", "policies.operation"],
    filters: { id: roleIds },
  })

  const policies: PolicyLike[] = []
  for (const role of roles ?? []) {
    const rolePolicies = (role as { policies?: Array<PolicyLike | null> } | null)?.policies ?? []
    for (const policy of rolePolicies) {
      if (policy) policies.push(policy)
    }
  }

  return policies
}

export function evaluateWalletTopUpResolutionPolicies(
  policies: PolicyLike[],
): WalletTopUpResolutionPermissions {
  const isSuperAdmin = policies.some(
    (policy) => policy?.resource === WILDCARD && policy?.operation === WILDCARD,
  )
  const hasRecheckAndMarkUnpaid = policies.some(
    (policy) =>
      (policy?.resource === WALLET_TOP_UP_RESOLUTION_RESOURCE || policy?.resource === WILDCARD) &&
      (policy?.operation === WALLET_TOP_UP_RESOLUTION_OPERATION || policy?.operation === WILDCARD),
  )

  return {
    can_recheck_and_mark_unpaid: isSuperAdmin || hasRecheckAndMarkUnpaid,
    can_approve: isSuperAdmin,
  }
}

export async function resolveWalletTopUpResolutionPermissions(
  container: MedusaContainer,
  actorId?: string | null,
  actorType?: string | null,
): Promise<WalletTopUpResolutionPermissions> {
  const policies = await loadActorRbacPolicies(container, actorId, actorType)
  if (!policies?.length) {
    return { can_recheck_and_mark_unpaid: false, can_approve: false }
  }
  return evaluateWalletTopUpResolutionPolicies(policies)
}
