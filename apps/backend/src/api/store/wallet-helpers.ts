import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

export const STORE_CREDIT_REFERENCE = "store-credit"
export const STORE_CREDIT_MODULE = "store_credit"

export type WalletAccount = {
  id: string
  currency_code?: string | null
  customer_id?: string | null
  balance?: number | string | null
  [key: string]: unknown
}

export const getAuthenticatedCustomerId = (req: { auth_context?: { actor_id?: string } }): string => {
  const customerId = req.auth_context?.actor_id
  if (!customerId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "برای استفاده از کیف پول ابتدا وارد حساب کاربری شوید.")
  }
  return customerId
}

export const toNumber = (value: unknown): number => {
  if (typeof value === "number") return value
  if (typeof value === "string" && value.trim() !== "") return Number(value)
  return 0
}

export const payableCartTotal = (cart: Record<string, any>): number => Math.max(toNumber(cart.total), 0)

export const loadCart = async (scope: any, cartId: string): Promise<Record<string, any>> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "id", "customer_id", "currency_code", "total", "completed_at", "credit_lines.*",
      "payment_collection.id", "payment_collection.amount", "payment_collection.payment_sessions.id",
    ],
    filters: { id: cartId },
  })

  const cart = data?.[0]
  if (!cart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `سبد خرید ${cartId} پیدا نشد.`)
  }
  return cart
}

export const assertCustomerOwnsActiveCart = (cart: Record<string, any>, customerId: string) => {
  if (cart.customer_id !== customerId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "این سبد خرید متعلق به مشتری وارد شده نیست.")
  }
  if (cart.completed_at) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید تکمیل شده است و امکان تغییر کیف پول ندارد.")
  }
  if (!cart.currency_code) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید واحد پولی معتبر ندارد.")
  }
}

export const listWalletAccounts = async (scope: any, customerId: string): Promise<WalletAccount[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const storeCreditModule = scope.resolve(STORE_CREDIT_MODULE)
  const { data } = await query.graph({
    entity: "store_credit_account",
    fields: ["id", "currency_code", "customer_id", "metadata", "created_at", "updated_at"],
    filters: { customer_id: customerId },
  })

  const accounts: WalletAccount[] = []
  for (const account of data ?? []) {
    const stats = await storeCreditModule.retrieveAccountStats({ account_id: account.id })
    accounts.push({ ...account, ...stats })
  }
  return accounts
}

export const findCurrencyWalletAccount = (accounts: WalletAccount[], currencyCode: string): WalletAccount | undefined => {
  return accounts.find((account) => account.currency_code === currencyCode)
}

export const normalizeWallet = (accounts: WalletAccount[], currencyCode?: string | null) => {
  const selected = currencyCode ? findCurrencyWalletAccount(accounts, currencyCode) : accounts[0]
  return {
    account: selected ?? null,
    accounts,
    balance: selected ? toNumber(selected.balance) : 0,
    currency_code: selected?.currency_code ?? currencyCode ?? null,
  }
}

export const validateApplyAmount = (amount: unknown, account: WalletAccount, cart: Record<string, any>): number | undefined => {
  if (amount === undefined || amount === null) return undefined
  const parsed = typeof amount === "number" ? amount : Number(amount)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "amount باید عددی مثبت باشد.")
  }
  const balance = toNumber(account.balance)
  if (parsed > balance) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "amount بیشتر از موجودی کیف پول است.")
  }
  if (parsed > payableCartTotal(cart)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "amount بیشتر از مبلغ قابل پرداخت سبد خرید است.")
  }
  return parsed
}

export const storeCreditLineIds = (cart: Record<string, any>): string[] => {
  return (cart.credit_lines ?? [])
    .filter((line: Record<string, any>) => line.reference === STORE_CREDIT_REFERENCE)
    .map((line: Record<string, any>) => line.id)
    .filter(Boolean)
}
