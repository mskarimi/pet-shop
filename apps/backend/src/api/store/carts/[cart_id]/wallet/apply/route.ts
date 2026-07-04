import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { addStoreCreditsToCartWorkflow } from "@medusajs/loyalty-plugin/workflows"

import {
  assertCustomerOwnsActiveCart,
  findCurrencyWalletAccount,
  getAuthenticatedCustomerId,
  listWalletAccounts,
  loadCart,
  normalizeWallet,
  validateApplyAmount,
} from "../../../../wallet-helpers"

type ApplyWalletBody = { amount?: number }

export async function POST(req: MedusaRequest<ApplyWalletBody>, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const cart = await loadCart(req.scope, req.params.cart_id)
  assertCustomerOwnsActiveCart(cart, customerId)

  const accounts = await listWalletAccounts(req.scope, customerId)
  const account = findCurrencyWalletAccount(accounts, cart.currency_code)
  if (!account) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "برای واحد پولی این سبد خرید حساب کیف پول پیدا نشد.")
  }

  const amount = validateApplyAmount(req.validatedBody?.amount ?? req.body?.amount, account, cart)
  const { result: credit_lines } = await addStoreCreditsToCartWorkflow(req.scope).run({
    input: { cart_id: cart.id, ...(amount !== undefined ? { amount } : {}) },
  })
  const updatedCart = await loadCart(req.scope, cart.id)

  res.status(200).json({
    success: true,
    cart: updatedCart,
    credit_lines,
    wallet: normalizeWallet(accounts, cart.currency_code),
  })
}
