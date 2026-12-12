import { MathBN, MedusaError } from "@medusajs/framework/utils"
import type {
  IStoreCreditModuleService,
  ModuleAccountTransaction,
} from "@medusajs/loyalty-plugin/types"

export type SettlementCredit = {
  account_id: string
  customer_id: string
  currency_code: string
  amount: number
  reference: "order_cancellation" | "sep_unapplied_payment" | "wallet_top_up"
  reference_id: string
}

const uncertainCredit = () => new MedusaError(
  MedusaError.Types.CONFLICT,
  "وضعیت واریز به کیف پول نیازمند بررسی است.",
)

async function verifyWallet(storeCredit: IStoreCreditModuleService, input: SettlementCredit) {
  if (input.currency_code !== "irr" || !Number.isSafeInteger(input.amount) || input.amount <= 0 || !input.reference_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ یا شناسه واریز معتبر نیست.")
  }

  const wallet = await storeCredit.retrieveStoreCreditAccount(input.account_id)
  if (wallet.customer_id !== input.customer_id || wallet.currency_code !== input.currency_code) {
    throw uncertainCredit()
  }
}

function matchesCredit(entry: ModuleAccountTransaction, input: SettlementCredit) {
  return entry.type === "credit"
    && entry.account_id === input.account_id
    && entry.reference === input.reference
    && entry.reference_id === input.reference_id
    && MathBN.eq(entry.amount, input.amount)
}

async function findCredit(storeCredit: IStoreCreditModuleService, input: SettlementCredit) {
  const filter = {
    reference: input.reference,
    reference_id: input.reference_id,
    type: "credit",
  }
  // The installed service forwards model filters, while the plugin's public
  // transaction filter type omits reference and type.
  const transactions = await storeCredit.listAccountTransactions(
    filter as typeof filter & Parameters<IStoreCreditModuleService["listAccountTransactions"]>[0],
  )
  const entries = transactions.filter((entry) => entry.type === "credit"
    && entry.reference === input.reference && entry.reference_id === input.reference_id)
  if (entries.length === 0) return null
  if (entries.length === 1 && matchesCredit(entries[0], input)) return entries[0]
  throw uncertainCredit()
}

export async function recoverSettlementCredit(storeCredit: IStoreCreditModuleService, input: SettlementCredit) {
  await verifyWallet(storeCredit, input)
  return await findCredit(storeCredit, input)
}

export async function creditSettlementOnce(storeCredit: IStoreCreditModuleService, input: SettlementCredit) {
  const existing = await recoverSettlementCredit(storeCredit, input)
  if (existing) return existing

  try {
    const entries = await storeCredit.creditAccounts([{
      account_id: input.account_id,
      amount: input.amount,
      reference: input.reference,
      reference_id: input.reference_id,
    }])
    if (entries.length === 1 && matchesCredit(entries[0], input)) return entries[0]
  } catch {
    // The loyalty module may have committed before returning. Read the
    // original credit on both a uniqueness conflict and a lost response.
  }

  const committed = await findCredit(storeCredit, input)
  if (!committed) throw uncertainCredit()
  return committed
}
