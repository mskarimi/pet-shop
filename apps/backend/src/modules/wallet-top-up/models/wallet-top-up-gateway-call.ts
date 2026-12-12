import { model } from "@medusajs/framework/utils"

const WalletTopUpGatewayCall = model.define("wallet_top_up_gateway_call", {
  id: model.id({ prefix: "wtucal" }).primaryKey(),
  top_up_id: model.text(),
  operation: model.enum(["request", "verify", "inquire"]),
  requested_at: model.dateTime(),
  completed_at: model.dateTime().nullable(),
  observation: model.json().nullable(),
}).indexes([
  { name: "IDX_wtu_gateway_call_top_up_requested", on: ["top_up_id", "requested_at", "id"] },
])

export default WalletTopUpGatewayCall
