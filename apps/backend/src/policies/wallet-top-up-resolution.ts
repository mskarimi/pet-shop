import { definePolicies } from "@medusajs/framework/utils"

export const WALLET_TOP_UP_RESOLUTION_RESOURCE = "wallet_top_up_resolution"
export const WALLET_TOP_UP_RESOLUTION_OPERATION = "recheck_and_mark_unpaid"
export const WALLET_TOP_UP_RESOLUTION_POLICY_NAME = "WalletTopUpRecheckAndMarkUnpaid"
export const WALLET_TOP_UP_RESOLUTION_POLICY_KEY =
  `${WALLET_TOP_UP_RESOLUTION_RESOURCE}:${WALLET_TOP_UP_RESOLUTION_OPERATION}`
export const WALLET_TOP_UP_RESOLUTION_POLICY_DESCRIPTION =
  "Recheck gateway and mark eligible original SEP wallet top-up attempts as unpaid (does not grant Approve or wallet balance adjustments)"

export const walletTopUpResolutionPolicies = definePolicies({
  name: WALLET_TOP_UP_RESOLUTION_POLICY_NAME,
  resource: WALLET_TOP_UP_RESOLUTION_RESOURCE,
  operation: WALLET_TOP_UP_RESOLUTION_OPERATION,
  description: WALLET_TOP_UP_RESOLUTION_POLICY_DESCRIPTION,
})
