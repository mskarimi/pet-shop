import { model } from "@medusajs/framework/utils"

export default model.define("sep_gateway_fixture", {
  id: model.id({ prefix: "sepfx" }).primaryKey(),
  attempt_id: model.text().unique(),
  amount: model.bigNumber(),
  verified_at: model.dateTime().nullable(),
  bank_tracking_code: model.text().nullable(),
  closed_at: model.dateTime().nullable(),
  paid_at: model.dateTime().nullable(),
})
