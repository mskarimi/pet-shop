"use server"

import { clearActiveCartIfMatching } from "./cart"

import { customerWalletService, walletService } from "@lib/api/services/wallet"
import type {
  StoreCreditAccountListParams,
  WalletTopUpInitiateInput,
  WalletTransactionsParams,
} from "@lib/api/services/wallet"
import medusaError from "@lib/util/medusa-error"

import {
  CACHE_TAGS,
  getStoreRequestHeaders,
  revalidateCacheTag,
} from "./cookies"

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

export const retrieveCustomerWallet = async () => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .retrieve({ headers })
    .catch((err) => medusaError(err))
}

export const listWalletTransactions = async (
  params: WalletTransactionsParams = {},
) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .listTransactions(params, { headers })
    .catch((err) => medusaError(err))
}

export const initiateWalletTopUp = async (
  input: WalletTopUpInitiateInput | number,
) => {
  const headers = await getStoreRequestHeaders()
  const body: WalletTopUpInitiateInput =
    typeof input === "number" ? { amount: input } : input

  return customerWalletService
    .initiateTopUp(body, { headers })
    .catch((err) => medusaError(err))
}

export const retrieveWalletTopUp = async (id: string) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .retrieveTopUp(id, { headers })
    .catch((err) => medusaError(err))
}

export const listWalletTopUps = async () => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .listTopUps({ headers })
    .catch((err) => medusaError(err))
}

export const completeCartWithStoreCredit = async (cartId: string) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .completeCartWithStoreCredit(
      cartId,
      { reason: "wallet_payment" },
      { headers },
    )
    .then(async (response) => {
      if (response.success && response.order_id && response.cart_id === cartId) {
        await clearActiveCartIfMatching(cartId)
      }
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.customers)
      await revalidateCacheTag(CACHE_TAGS.wallet)

      return response
    })
    .catch((err) => medusaError(err))
}
