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

export type WalletResponse = {
  wallet: CustomerWallet
}

export type CompleteCartWithStoreCreditInput = {
  reason?: string
}

export type CompleteCartWithStoreCreditResponse = {
  success: true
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
