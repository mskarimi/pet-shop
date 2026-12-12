import { model } from "@medusajs/framework/utils"

const WalletTopUpDiscrepancyReview = model.define("wallet_top_up_discrepancy_review", {
  id: model.id({ prefix: "wturv" }).primaryKey(),
  top_up_id: model.text(),
  customer_id: model.text(),
  currency_code: model.text(),
  status: model.enum(["open", "insufficient_balance", "resolved_no_adjustment", "resolved_adjusted"]),
  discrepancy_key: model.text(),
  source: model.text(),
  summary: model.text().nullable(),
  evidence: model.json().nullable(),
  decision_id: model.text().nullable(),
  decision_type: model.enum(["no_adjustment", "credit", "debit"]).nullable(),
  approved_amount: model.number().nullable(),
  operator_id: model.text().nullable(),
  reason: model.text().nullable(),
  evidence_reference: model.text().nullable(),
  store_credit_account_id: model.text().nullable(),
  store_credit_transaction_id: model.text().nullable(),
  resolved_at: model.dateTime().nullable(),
})

export default WalletTopUpDiscrepancyReview
