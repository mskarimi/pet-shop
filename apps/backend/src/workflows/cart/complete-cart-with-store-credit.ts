import { MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { addStoreCreditsToCartWorkflow } from "@medusajs/loyalty-plugin/workflows"
import { completeCartWorkflow, deleteCartCreditLinesWorkflow, refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import {
  findCurrencyWalletAccount,
  listWalletAccounts,
  normalizeWallet,
  payableCartTotal,
  storeCreditLineIds,
  toNumber,
} from "../../api/store/wallet-helpers"

type Input = { cart_id: string; customer_id: string; reason?: string }

type Output = {
  success: true
  cart_id: string
  order_id: string | null
  order: unknown
  already_completed: boolean
  wallet: ReturnType<typeof normalizeWallet>
}

const getOrderId = (value: unknown): string | null => {
  if (value && typeof value === "object") {
    const object = value as Record<string, any>
    if (typeof object.id === "string" && object.id.startsWith("order_")) return object.id
    if (typeof object.order?.id === "string") return object.order.id
  }
  return null
}

const findOrderIdForCart = async (query: any, cartId: string): Promise<string | null> => {
  const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
  return typeof data?.[0]?.order_id === "string" ? data[0].order_id : null
}

const loadCheckoutCart = async (query: any, cartId: string) => {
  const { data } = await query.graph({
    entity: "cart",
    fields: [
      "id", "customer_id", "currency_code", "total", "completed_at", "email",
      "items.id", "shipping_address.id", "billing_address.id", "shipping_methods.id",
      "credit_lines.*", "payment_collection.id", "payment_collection.amount",
    ],
    filters: { id: cartId },
  })
  return data?.[0] as Record<string, any> | undefined
}

const validateCartForWalletCompletion = (cart: Record<string, any>, customerId: string) => {
  if (cart.customer_id !== customerId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "این سبد خرید متعلق به مشتری وارد شده نیست.")
  if (!cart.currency_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید واحد پولی معتبر ندارد.")
  if (!Array.isArray(cart.items) || cart.items.length === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید خالی است.")
  if (!cart.email) throw new MedusaError(MedusaError.Types.INVALID_DATA, "برای تکمیل سفارش ایمیل مشتری لازم است.")
  if (!cart.shipping_address?.id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "آدرس ارسال سبد خرید کامل نیست.")
  if (!Array.isArray(cart.shipping_methods) || cart.shipping_methods.length === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "روش ارسال برای سبد خرید انتخاب نشده است.")
}

const completeWithStoreCreditStep = createStep("complete-cart-with-store-credit-step", async (input: Input, { container }) => {
  const query = container.resolve("query") as any
  const cart = await loadCheckoutCart(query, input.cart_id)
  if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سبد خرید ${input.cart_id} پیدا نشد.`)

  const accounts = await listWalletAccounts(container, input.customer_id)
  const wallet = normalizeWallet(accounts, cart.currency_code)

  if (cart.completed_at) {
    const orderId = await findOrderIdForCart(query, input.cart_id)
    if (orderId) {
      return new StepResponse<Output>({ success: true, cart_id: input.cart_id, order_id: orderId, order: null, already_completed: true, wallet })
    }
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید قبلاً تکمیل شده است.")
  }

  validateCartForWalletCompletion(cart, input.customer_id)

  const account = findCurrencyWalletAccount(accounts, cart.currency_code)
  if (!account) throw new MedusaError(MedusaError.Types.INVALID_DATA, "برای واحد پولی این سبد خرید حساب کیف پول پیدا نشد.")

  const payable = payableCartTotal(cart)
  if (payable <= 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل پرداخت سبد خرید معتبر نیست.")
  if (toNumber(account.balance) < payable) throw new MedusaError(MedusaError.Types.INVALID_DATA, "موجودی کیف پول برای پرداخت کامل این سفارش کافی نیست.")

  const existingLineIds = storeCreditLineIds(cart)
  if (existingLineIds.length) {
    await deleteCartCreditLinesWorkflow(container).run({ input: { id: existingLineIds } })
    await refreshCartItemsWorkflow(container).run({ input: { cart_id: cart.id } })
  }

  await addStoreCreditsToCartWorkflow(container).run({ input: { cart_id: cart.id, amount: payable } })
  const refreshed = await loadCheckoutCart(query, cart.id)
  if (!refreshed) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سبد خرید ${cart.id} پیدا نشد.`)
  if (payableCartTotal(refreshed) > 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "اعتبار کیف پول مبلغ سفارش را کامل پوشش نداد.")

  const { errors, result } = await completeCartWorkflow(container).run({ input: { id: cart.id }, throwOnError: false })
  if (errors?.[0]) {
    const message = (errors[0] as any)?.message ?? (errors[0] as any)?.error?.message ?? "خطا در تکمیل سفارش با کیف پول."
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, message)
  }

  const orderId = getOrderId(result) ?? await findOrderIdForCart(query, cart.id)
  if (!orderId) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "سفارش پس از پرداخت کیف پول پیدا نشد.")
  return new StepResponse<Output>({ success: true, cart_id: cart.id, order_id: orderId, order: result, already_completed: false, wallet })
})

export const completeCartWithStoreCreditWorkflow = createWorkflow("complete-cart-with-store-credit", (input: Input) => {
  const result = completeWithStoreCreditStep(input)
  return new WorkflowResponse(result)
})
