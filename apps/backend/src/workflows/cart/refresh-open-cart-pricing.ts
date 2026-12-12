import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { refetchCart } from "@medusajs/medusa/api/store/carts/helpers"
import { defaultStoreCartFields } from "@medusajs/medusa/api/store/carts/query-config"

import { activeCheckoutForMutation, paymentInProgress, withCartAdmission } from "./admission"
import {
  assertCartAccess,
  hasCompletedOrderForCart,
  loadCartForQuote,
  repriceCartUnderAdmissionLock,
} from "./cart-quote"

type RefreshOpenCartPricingInput = {
  cart_id: string
  actor_id?: string | null
  allowed_sales_channel_ids?: string[]
  cart_fields?: string[]
}

type RefreshOpenCartPricingOutput =
  | {
      completed: true
    }
  | {
      completed: false
      cart: Record<string, unknown>
      quote_revision: string
      price_changed: boolean
    }

const refreshOpenCartPricingStep = createStep(
  "refresh-open-cart-pricing-step",
  async (input: RefreshOpenCartPricingInput, { container }) => {
    const result = await withCartAdmission(container, input.cart_id, async (): Promise<RefreshOpenCartPricingOutput> => {
      const cart = await loadCartForQuote(container, input.cart_id)
      assertCartAccess(cart, {
        actorId: input.actor_id,
        allowedSalesChannelIds: input.allowed_sales_channel_ids,
      })

      if (cart.completed_at || await hasCompletedOrderForCart(container, cart.id)) {
        return { completed: true }
      }

      if (await activeCheckoutForMutation(container, cart.id)) {
        throw paymentInProgress()
      }

      const reprice = await repriceCartUnderAdmissionLock(container, cart.id)
      const fields = input.cart_fields?.length ? input.cart_fields : defaultStoreCartFields
      const storeCart = await refetchCart(cart.id, container, fields)

      return {
        completed: false,
        cart: storeCart as Record<string, unknown>,
        quote_revision: reprice.quote_revision,
        price_changed: reprice.changed,
      }
    })

    return new StepResponse<RefreshOpenCartPricingOutput>(result)
  },
)

export const refreshOpenCartPricingWorkflow = createWorkflow(
  "refresh-open-cart-pricing",
  (input: RefreshOpenCartPricingInput) => {
    return new WorkflowResponse(refreshOpenCartPricingStep(input))
  },
)
