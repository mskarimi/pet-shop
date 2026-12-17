"use server"

import { isSepIssuanceFailedError, parseSepBlockedRetry } from "@lib/api/services/sep-retry"

import { clearActiveCartIfMatching } from "./cart"

import { ApiError } from "@lib/api"
import {
  isCartQuoteConflictPayload,
  type CartQuoteConflictPayload,
} from "@lib/api/services/carts"
import { customerWalletService, walletService } from "@lib/api/services/wallet"
import type {
  CompleteCartWithStoreCreditResponse,
  StoreCreditAccountListParams,
  WalletTopUpInitiateInput,
  WalletTopUpsParams,
  WalletTransactionsParams,
} from "@lib/api/services/wallet"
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
    .catch((err: unknown) => {
      if (isSepIssuanceFailedError(err)) {
        return { sepIssuanceFailed: true as const }
      }
      return parseSepBlockedRetry(err) ?? medusaError(err)
    })
}

export const retrieveWalletTopUp = async (id: string) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .retrieveTopUp(id, { headers })
    .catch((err) => medusaError(err))
}

export const listWalletTopUps = async (params: WalletTopUpsParams = {}) => {
  const headers = await getStoreRequestHeaders()

  return customerWalletService
    .listTopUps(params, { headers })
    .catch((err) => medusaError(err))
}

export type CompleteCartWithStoreCreditActionResult =
  | {
      status: "completed"
      data: CompleteCartWithStoreCreditResponse
    }
  | {
      status: "quote_changed"
      conflict: CartQuoteConflictPayload
    }

export const completeCartWithStoreCredit = async ({
  cartId,
  quoteRevision,
  fields,
}: {
  cartId: string
  quoteRevision: string
  fields?: string
}): Promise<CompleteCartWithStoreCreditActionResult> => {
  const headers = await getStoreRequestHeaders()

  try {
    const response = await customerWalletService.completeCartWithStoreCredit(
      cartId,
      { reason: "wallet_payment", quote_revision: quoteRevision },
      {
        headers,
        params: fields ? { fields } : undefined,
      },
    )
    if (response.success && response.order_id && response.cart_id === cartId) {
      await clearActiveCartIfMatching(cartId)
    }

    return {
      status: "completed",
      data: response,
    }
  } catch (err: unknown) {
    if (
      err instanceof ApiError &&
      err.status === 409 &&
      isCartQuoteConflictPayload(err.details)
    ) {
      return {
        status: "quote_changed",
        conflict: err.details,
      }
    }
    if (err instanceof ApiError) {
      throw new Error(err.message)
    }
    return medusaError(err)
  }
}
