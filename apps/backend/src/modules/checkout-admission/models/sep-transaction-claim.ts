import { model } from "@medusajs/framework/utils"

const SepTransactionClaim = model.define("sep_transaction_claim", {
  id: model.id({ prefix: "septx" }).primaryKey(),
  namespace: model.enum(["live", "fixture"]),
  gateway_transaction_id: model.text(),
  payable_link_key: model.text().nullable(),
  purpose: model.enum(["checkout", "wallet_top_up"]),
  attempt_id: model.text(),
}).indexes([
  { name: "IDX_sep_transaction_claim_namespace_trx", on: ["namespace", "gateway_transaction_id"], unique: true },
  { name: "IDX_sep_transaction_claim_payable_link", on: ["namespace", "payable_link_key"], unique: true },
  { name: "IDX_sep_transaction_claim_purpose_attempt", on: ["purpose", "attempt_id"] },
])

export default SepTransactionClaim
