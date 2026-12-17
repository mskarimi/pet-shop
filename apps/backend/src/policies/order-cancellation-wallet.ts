import { definePolicies } from "@medusajs/framework/utils"

export const ORDER_CANCELLATION_WALLET_RESOURCE = "order_cancellation_wallet"
export const ORDER_CANCELLATION_WALLET_OPERATION = "cancel_to_wallet"
export const ORDER_CANCELLATION_WALLET_POLICY_NAME = "OrderCancellationWalletCancelToWallet"
export const ORDER_CANCELLATION_WALLET_POLICY_KEY =
  `${ORDER_CANCELLATION_WALLET_RESOURCE}:${ORDER_CANCELLATION_WALLET_OPERATION}`
export const ORDER_CANCELLATION_WALLET_POLICY_DESCRIPTION =
  "Cancel eligible fully wallet-paid orders and restore the original Rial debit to customer store-credit wallet (also requires order:read)"

export const orderCancellationWalletPolicies = definePolicies({
  name: ORDER_CANCELLATION_WALLET_POLICY_NAME,
  resource: ORDER_CANCELLATION_WALLET_RESOURCE,
  operation: ORDER_CANCELLATION_WALLET_OPERATION,
  description: ORDER_CANCELLATION_WALLET_POLICY_DESCRIPTION,
})
