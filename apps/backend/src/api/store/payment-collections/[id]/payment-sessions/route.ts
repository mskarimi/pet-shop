import type { MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { POST as nativePOST } from "@medusajs/medusa/api/store/payment-collections/[id]/payment-sessions/route"
import { guardCartMutation, getPaymentCollectionCart } from "../../../../checkout-admission"
import { resolveMedusaPaymentProviderMode } from "../../../../../modules/payment-jibimo/config"
import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../../../../modules/payment-jibimo/utils"
import {
  assertCartAccess,
  buildQuoteConflictPayload,
  CART_COMPLETED_MESSAGE,
  CONFLICT_CART_FIELDS,
  hasCompletedOrderForCart,
  loadCartForQuote,
  QUOTE_REVISION_REQUIRED_MESSAGE,
  repriceCartUnderAdmissionLock,
} from "../../../../../workflows/cart/cart-quote"

export const POST = guardCartMutation(async (req: Parameters<typeof nativePOST>[0], res: Parameters<typeof nativePOST>[1]) => {
  const body = (req as { validatedBody?: { provider_id?: string; data?: Record<string, unknown> } }).validatedBody
  const cartId = await getPaymentCollectionCart(req as Parameters<typeof getPaymentCollectionCart>[0])

  if (cartId && body?.provider_id === JIBIMO_PAYMENT_PROVIDER_ID && resolveMedusaPaymentProviderMode() !== "disabled") {
    const cart = await loadCartForQuote(req.scope, cartId)
    assertCartAccess(cart, {
      actorId: (req as any).auth_context?.actor_id ?? null,
      allowedSalesChannelIds: (req as any).publishable_key_context?.sales_channel_ids,
    })

    if (cart.completed_at || await hasCompletedOrderForCart(req.scope, cartId)) {
      ;(res as MedusaResponse).status(409).json({ type: "conflict", code: "cart_completed", message: CART_COMPLETED_MESSAGE })
      return
    }

    const rawQuoteRevision = body.data?.quote_revision
    const quoteRevision = typeof rawQuoteRevision === "string" ? rawQuoteRevision.trim() : ""
    if (!quoteRevision) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, QUOTE_REVISION_REQUIRED_MESSAGE, "quote_revision_required")
    }

    const reprice = await repriceCartUnderAdmissionLock(req.scope, cartId)
    if (reprice.quote_revision !== quoteRevision) {
      const conflict = await buildQuoteConflictPayload(req.scope, {
        cartId,
        reprice,
        cartFields: CONFLICT_CART_FIELDS,
      })
      res.setHeader("Cache-Control", "no-store")
      ;(res as MedusaResponse).status(409).json(conflict)
      return
    }
  }

  await nativePOST(req, res)
}, getPaymentCollectionCart)
