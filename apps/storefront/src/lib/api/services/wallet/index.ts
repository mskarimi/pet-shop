import type { CompletedCheckoutOutcome } from "../payment"
import { apiGet, apiPost, ApiRequestOptions } from "@lib/api"

export type StoreCreditAccount = {
  id: string
  customer_id?: string | null
  currency_code: string
  balance: number
  code?: string | null
  [key: string]: unknown
}

export type StoreCreditAccountsResponse = {
  store_credit_accounts: StoreCreditAccount[]
  count: number
  offset: number
  limit: number
}

export type StoreCreditAccountResponse = {
  store_credit_account: StoreCreditAccount
}

export type StoreCreditAccountListParams = {
  currency_code: string
  limit?: number
  offset?: number
} & Record<string, unknown>

export const walletService = {
  listStoreCreditAccounts: (
    params: StoreCreditAccountListParams,
    config?: ApiRequestOptions,
  ) =>
    apiGet<StoreCreditAccountsResponse>("/store/store-credit-accounts", {
      ...config,
      params,
    }),
  retrieveStoreCreditAccount: (id: string, config?: ApiRequestOptions) =>
    apiGet<StoreCreditAccountResponse>(
      `/store/store-credit-accounts/${id}`,
      config,
    ),
}

export type WalletAccount = StoreCreditAccount

export type CustomerWallet = {
  account: WalletAccount | null
  accounts: WalletAccount[]
  balance: number
  currency_code: string | null
}

export type WalletTopUpMethod = "sep" | "mock"

export type WalletTopUpMethods = {
  sep: {
    enabled: boolean
    eligible: boolean
    min_amount: number
    max_amount: number
  }
  mock: {
    enabled: boolean
  }
}

export type WalletResponse = {
  wallet: CustomerWallet
  top_up?: {
    methods: WalletTopUpMethods
  }
}

export type WalletTransactionType =
  | "wallet_top_up"
  | "wallet_payment"
  | "order_cancellation_refund"
  | "manual_credit"
  | "manual_debit"
  | "Refund_for_canceled_order"

export type WalletTransaction = {
  id: string
  type: WalletTransactionType
  direction: "credit" | "debit"
  amount: number
  currency_code: string
  status?: string | null
  description?: string | null
  reference?: string | null
  order_id?: string | null
  order_display_id?: number | string | null
  created_at: string
  metadata?: Record<string, unknown> | null
}

export type WalletTransactionsParams = {
  limit?: number
  offset?: number
}

export type WalletTransactionsResponse = {
  transactions: WalletTransaction[]
  count: number
  limit: number
  offset: number
}

export type WalletTopUpStatus =
  | "pending"
  | "processing"
  | "succeeded"
  | "failed"
  | "cancelled"

export type WalletTopUp = {
  id: string
  customer_id?: string | null
  amount: number
  currency_code: "irr" | string
  gateway?: "sep" | "jibimo" | string
  status: WalletTopUpStatus
  payment_reference?: string | null
  gateway_transaction_id?: string | null
  bank_tracking_code?: string | null
  store_credit_account_id?: string | null
  store_credit_transaction_id?: string | null
  failure_reason?: string | null
  processed_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  [key: string]: unknown
}

export type WalletTopUpInitiateInput = {
  amount: number
  method?: WalletTopUpMethod
  idempotency_key?: string
}

export type WalletTopUpResponse = {
  top_up: WalletTopUp
  status?: string
}

export type WalletTopUpsParams = {
  limit?: number
  offset?: number
}

export type WalletTopUpsResponse = {
  top_ups: WalletTopUp[]
  count: number
  limit: number
  offset: number
}

export type WalletTopUpInitiateResponse = WalletTopUpResponse & {
  payment: {
    redirect_url?: string | null
    trx?: string | null
    [key: string]: unknown
  }
}

export type CompleteCartWithStoreCreditInput = {
  reason?: string
  quote_revision?: string
}

export type CompleteCartWithStoreCreditResponse = {
  success: boolean
  checkout_outcome?: CompletedCheckoutOutcome
  cart_id: string
  order_id: string | null
  order: ({ id?: string | null } & Record<string, unknown>) | null
  already_completed: boolean
  wallet: CustomerWallet
  message?: string
}

export const customerWalletService = {
  retrieve: (config?: ApiRequestOptions) =>
    apiGet<WalletResponse>("/store/customers/me/wallet", config),
  listTransactions: (
    params: WalletTransactionsParams = {},
    config?: ApiRequestOptions,
  ) =>
    apiGet<WalletTransactionsResponse>(
      "/store/customers/me/wallet/transactions",
      { ...config, params },
    ),
  initiateTopUp: (body: WalletTopUpInitiateInput, config?: ApiRequestOptions) =>
    apiPost<WalletTopUpInitiateResponse, WalletTopUpInitiateInput>(
      "/store/wallet/top-up/initiate",
      body,
      config,
    ),
  retrieveTopUp: (id: string, config?: ApiRequestOptions) =>
    apiGet<WalletTopUpResponse>(`/store/wallet/top-up/${id}`, config),
  listTopUps: (params: WalletTopUpsParams = {}, config?: ApiRequestOptions) =>
    apiGet<WalletTopUpsResponse>("/store/wallet/top-ups", {
      ...config,
      params,
    }),
  completeCartWithStoreCredit: (
    cartId: string,
    body: CompleteCartWithStoreCreditInput = { reason: "wallet_payment" },
    config?: ApiRequestOptions,
  ) =>
    apiPost<
      CompleteCartWithStoreCreditResponse,
      CompleteCartWithStoreCreditInput
    >(`/store/carts/${cartId}/complete-with-store-credit`, body, config),
}
