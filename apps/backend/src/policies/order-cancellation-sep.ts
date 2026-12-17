import { definePolicies } from "@medusajs/framework/utils"

export const ORDER_CANCELLATION_SEP_RESOURCE = "order_cancellation_sep"
export const ORDER_CANCELLATION_SEP_OPERATION = "cancel_to_wallet"
export const ORDER_CANCELLATION_SEP_POLICY_NAME = "OrderCancellationSepCancelToWallet"
export const ORDER_CANCELLATION_SEP_POLICY_KEY =
  `${ORDER_CANCELLATION_SEP_RESOURCE}:${ORDER_CANCELLATION_SEP_OPERATION}`
export const ORDER_CANCELLATION_SEP_POLICY_DESCRIPTION =
  "Cancel eligible SEP orders and refund captured Rial amount to customer store-credit wallet (also requires order:read)"

export const orderCancellationSepPolicies = definePolicies({
  name: ORDER_CANCELLATION_SEP_POLICY_NAME,
  resource: ORDER_CANCELLATION_SEP_RESOURCE,
  operation: ORDER_CANCELLATION_SEP_OPERATION,
  description: ORDER_CANCELLATION_SEP_POLICY_DESCRIPTION,
})
