import { model } from "@medusajs/framework/utils"

const OrderCancellation = model.define("order_cancellation", {
  id: model.id({ prefix: "ordcan" }).primaryKey(),
  order_id: model.text(),
  customer_id: model.text(),
  amount: model.number().nullable(),
  currency_code: model.text().nullable(),
  status: model.text(),
  reason: model.text().nullable(),
  initiated_by_actor_type: model.text().nullable(),
  initiated_by_actor_id: model.text().nullable(),
  ledger_reference_id: model.text().nullable(),
  store_credit_account_id: model.text().nullable(),
  store_credit_transaction_id: model.text().nullable(),
  error_message: model.text().nullable(),
})

export default OrderCancellation
