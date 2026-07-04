import { apiGet, ApiRequestOptions } from "@lib/api"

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
