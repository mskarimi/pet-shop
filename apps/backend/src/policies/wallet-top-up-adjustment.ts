import { definePolicies } from "@medusajs/framework/utils"

export const WALLET_TOP_UP_ADJUSTMENT_RESOURCE = "wallet_top_up_adjustment"
export const WALLET_TOP_UP_ADJUSTMENT_OPERATION = "review_and_adjust"
export const WALLET_TOP_UP_ADJUSTMENT_POLICY_NAME = "WalletTopUpReviewAndAdjust"
export const WALLET_TOP_UP_ADJUSTMENT_POLICY_KEY =
  `${WALLET_TOP_UP_ADJUSTMENT_RESOURCE}:${WALLET_TOP_UP_ADJUSTMENT_OPERATION}`
export const WALLET_TOP_UP_ADJUSTMENT_POLICY_DESCRIPTION =
  "Open and resolve wallet top-up discrepancy reviews and post manual wallet balance adjustments (does not grant original SEP recheck, Mark as unpaid, or Approve)"

export const walletTopUpAdjustmentPolicies = definePolicies({
  name: WALLET_TOP_UP_ADJUSTMENT_POLICY_NAME,
  resource: WALLET_TOP_UP_ADJUSTMENT_RESOURCE,
  operation: WALLET_TOP_UP_ADJUSTMENT_OPERATION,
  description: WALLET_TOP_UP_ADJUSTMENT_POLICY_DESCRIPTION,
})
