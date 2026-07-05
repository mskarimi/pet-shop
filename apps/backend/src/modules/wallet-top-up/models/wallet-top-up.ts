import { model } from "@medusajs/framework/utils"

const WalletTopUp = model.define("wallet_top_up", {
  id: model.id({ prefix: "wtu" }).primaryKey(),
  customer_id: model.text(),
  amount: model.number(),
  currency_code: model.text(),
  gateway: model.text(),
  status: model.text(),
  payment_reference: model.text().unique(),
  gateway_transaction_id: model.text().nullable(),
  store_credit_account_id: model.text().nullable(),
  store_credit_transaction_id: model.text().nullable(),
  failure_reason: model.text().nullable(),
  verification_metadata: model.json().nullable(),
  processed_at: model.dateTime().nullable(),
})

export default WalletTopUp
