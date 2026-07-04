import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteCartCreditLinesWorkflow, refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertCustomerOwnsActiveCart,
  getAuthenticatedCustomerId,
  listWalletAccounts,
  loadCart,
  normalizeWallet,
  storeCreditLineIds,
} from "../../../../wallet-helpers"

export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  const customerId = getAuthenticatedCustomerId(req as any)
  const cart = await loadCart(req.scope, req.params.cart_id)
  assertCustomerOwnsActiveCart(cart, customerId)

  const creditLineIds = storeCreditLineIds(cart)
  if (creditLineIds.length) {
    await deleteCartCreditLinesWorkflow(req.scope).run({ input: { id: creditLineIds } })
    await refreshCartItemsWorkflow(req.scope).run({ input: { cart_id: cart.id } })
  }

  const updatedCart = await loadCart(req.scope, cart.id)
  const accounts = await listWalletAccounts(req.scope, customerId)
  res.status(200).json({
    success: true,
    cart: updatedCart,
    removed_credit_line_ids: creditLineIds,
    wallet: normalizeWallet(accounts, cart.currency_code),
  })
}
