"use server"

import { walletService } from "@lib/api/services/wallet"
import type { StoreCreditAccountListParams } from "@lib/api/services/wallet"
import medusaError from "@lib/util/medusa-error"

import { getStoreRequestHeaders } from "./cookies"

const DEFAULT_STORE_CREDIT_CURRENCY_CODE = "irr"

export const listStoreCreditAccounts = async (
  params: StoreCreditAccountListParams = {
    currency_code: DEFAULT_STORE_CREDIT_CURRENCY_CODE,
  },
) => {
  const headers = await getStoreRequestHeaders()

  return walletService
    .listStoreCreditAccounts(params, { headers })
    .catch((err) => medusaError(err))
}

export const retrieveStoreCreditAccount = async (id: string) => {
  const headers = await getStoreRequestHeaders()

  return walletService
    .retrieveStoreCreditAccount(id, { headers })
    .catch((err) => medusaError(err))
}
