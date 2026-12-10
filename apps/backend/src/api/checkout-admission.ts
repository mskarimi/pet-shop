import type { MedusaResponse } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { SEP_PROVIDER_ID } from "../modules/payment-sep/capture-state"
import { activeCheckoutForMutation, PAYMENT_IN_PROGRESS_MESSAGE, withCartAdmission } from "../workflows/cart/admission"

type CartRequest = { scope: MedusaContainer; params: Record<string, string> }

export function guardCartMutation<Request extends CartRequest, Response extends MedusaResponse>(
  handle: (req: Request, res: Response) => Promise<void>,
  getCartId: (req: Request) => string | null | Promise<string | null> = (req) => req.params.id,
) {
  return async (req: Request, res: Response) => {
    const cartId = await getCartId(req)
    if (!cartId) return await handle(req, res)
    await withCartAdmission(req.scope, cartId, async () => {
      if (await activeCheckoutForMutation(req.scope, cartId)) {
        res.status(409).json({ type: "conflict", code: "invalid_state", message: PAYMENT_IN_PROGRESS_MESSAGE })
        return
      }
      await handle(req, res)
    })
  }
}

export async function getPaymentCollectionCart(
  req: CartRequest & { validatedBody?: unknown },
) {
  const body = req.validatedBody
  if (body && typeof body === "object" && "provider_id" in body && body.provider_id === SEP_PROVIDER_ID) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "برای پرداخت سپ از مسیر پرداخت سبد خرید استفاده کنید.")
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart_payment_collection",
    fields: ["cart_id"],
    filters: { payment_collection_id: req.params.id },
  })
  return data[0]?.cart_id ?? null
}
