import { model } from "@medusajs/framework/utils"

const PaymentResult = model.define("payment_result", {
  id: model.id({ prefix: "payres" }).primaryKey(),
  provider: model.text(),
  trx: model.text().unique(),
  status: model.text(),
  amount: model.number().nullable(),
  currency_code: model.text().nullable(),
  reference_id: model.text().nullable(),
  tracking_id: model.text().nullable(),
  order_id: model.text().nullable(),
  payment_session_id: model.text().nullable(),
  cart_id: model.text().nullable(),
  state_code: model.number().nullable(),
  verified_at: model.dateTime().nullable(),
})

export default PaymentResult
