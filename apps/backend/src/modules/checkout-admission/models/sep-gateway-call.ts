import { model } from "@medusajs/framework/utils"

export default model.define("sep_gateway_call", {
  id: model.id({ prefix: "sepcal" }).primaryKey(),
  attempt_id: model.text(),
  operation: model.enum(["verify", "inquire"]),
  requested_at: model.dateTime(),
  completed_at: model.dateTime().nullable(),
  observation: model.json().nullable(),
}).indexes([
  { name: "IDX_sep_gateway_call_attempt_requested", on: ["attempt_id", "requested_at", "id"] },
])
