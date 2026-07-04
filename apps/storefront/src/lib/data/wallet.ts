"use server"

import { customerWalletService, walletService } from "@lib/api/services/wallet"
import type { ApplyWalletInput } from "@lib/api/services/wallet"
import type { StoreCreditAccountListParams } from "@lib/api/services/wallet"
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

export const applyWalletToCart = async (
  cartId: string,
  body: ApplyWalletInput = {},
) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .applyToCart(cartId, body, { headers })
    .then(async (response) => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.customers)
      await revalidateCacheTag(CACHE_TAGS.wallet)

      return response
    })
    .catch((err) => medusaError(err))
}

export const removeWalletFromCart = async (cartId: string) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .removeFromCart(cartId, { headers })
    .then(async (response) => {
      await revalidateCacheTag(CACHE_TAGS.carts)
      await revalidateCacheTag(CACHE_TAGS.customers)
      await revalidateCacheTag(CACHE_TAGS.wallet)

      return response
    })
    .catch((err) => medusaError(err))
}
