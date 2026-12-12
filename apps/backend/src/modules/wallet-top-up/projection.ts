import { MathBN } from "@medusajs/framework/utils"
import type { InferTypeOf } from "@medusajs/framework/types"
import type WalletTopUp from "./models/wallet-top-up"

type WalletTopUpRow = InferTypeOf<typeof WalletTopUp>

export type StoreWalletTopUpDto = {
  id: string
  customer_id: string
  amount: number
  currency_code: string
  gateway: string
  status: string
  payment_reference: string
  gateway_transaction_id: string | null
  bank_tracking_code: string | null
  store_credit_account_id: string | null
  store_credit_transaction_id: string | null
  failure_reason: string | null
  processed_at: Date | string | null
  created_at?: Date | string | null
  updated_at?: Date | string | null
}

export function projectStoreWalletTopUp(row: WalletTopUpRow): StoreWalletTopUpDto {
  return {
    id: row.id,
    customer_id: row.customer_id,
    amount: MathBN.convert(row.amount ?? 0).toNumber(),
    currency_code: row.currency_code,
    gateway: row.gateway,
    status: row.status,
    payment_reference: row.payment_reference,
    gateway_transaction_id: row.gateway_transaction_id ?? null,
    bank_tracking_code: row.bank_tracking_code ?? null,
    store_credit_account_id: row.store_credit_account_id ?? null,
    store_credit_transaction_id: row.store_credit_transaction_id ?? null,
    failure_reason: row.failure_reason ?? null,
    processed_at: row.processed_at ?? null,
    created_at: (row as { created_at?: Date | string | null }).created_at ?? null,
    updated_at: (row as { updated_at?: Date | string | null }).updated_at ?? null,
  }
}
