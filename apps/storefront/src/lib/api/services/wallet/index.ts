import { apiDelete, apiGet, apiPost, ApiRequestOptions } from "@lib/api"
import type { HttpTypes } from "@medusajs/types"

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

export type ApplyWalletInput = {
  amount?: number
}

export type WalletCartResponse = {
  success: true
  cart: HttpTypes.StoreCart
  credit_lines: Record<string, unknown>[]
  wallet: CustomerWallet
}

export type WalletRemoveResponse = {
  success: true
  cart: HttpTypes.StoreCart
  removed_credit_line_ids: string[]
  wallet: CustomerWallet
}

export const customerWalletService = {
  retrieve: (config?: ApiRequestOptions) =>
    apiGet<WalletResponse>("/store/customers/me/wallet", config),
  applyToCart: (
    cartId: string,
    body: ApplyWalletInput = {},
    config?: ApiRequestOptions,
  ) =>
    apiPost<WalletCartResponse, ApplyWalletInput>(
      `/store/carts/${cartId}/wallet/apply`,
      body,
      config,
    ),
  removeFromCart: (cartId: string, config?: ApiRequestOptions) =>
    apiDelete<WalletRemoveResponse>(
      `/store/carts/${cartId}/wallet/remove`,
      config,
    ),
}
