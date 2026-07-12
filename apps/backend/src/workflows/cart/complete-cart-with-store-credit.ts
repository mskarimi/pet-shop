import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import type { IStoreCreditModuleService, ModuleAccountTransaction } from "@medusajs/loyalty-plugin/types"
import { addStoreCreditsToCartWorkflow } from "@medusajs/loyalty-plugin/workflows"
import {
  completeCartWorkflow,
  createOrderPaymentCollectionWorkflow,
  getOrderDetailWorkflow,
  deleteCartCreditLinesWorkflow,
  markPaymentCollectionAsPaid,
  refreshCartItemsWorkflow,
  updateCartWorkflow,
  updateOrderWorkflow,
} from "@medusajs/medusa/core-flows"

import {
  findCurrencyWalletAccount,
  listWalletAccounts,
  normalizeWallet,
  payableCartTotal,
  STORE_CREDIT_MODULE,
  storeCreditLineIds,
  toNumber,
} from "../../api/store/wallet-helpers"
import { normalizeIranianMobilePhone } from "../../modules/otp-auth/phone"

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

const CHECKOUT_CART_FIELDS = [
  "id", "customer_id", "currency_code", "email", "completed_at", "metadata",
  "total", "subtotal", "item_total", "item_subtotal", "shipping_total", "discount_total", "tax_total", "credit_line_total", "original_total",
  "items.id", "items.quantity", "items.unit_price", "items.total", "items.subtotal", "items.original_total", "items.original_subtotal",
  "shipping_address.id", "billing_address.id",
  "shipping_methods.id", "shipping_methods.amount", "shipping_methods.total", "shipping_methods.subtotal", "shipping_methods.original_total",
  "credit_lines.id", "credit_lines.amount", "credit_lines.reference", "credit_lines.reference_id",
  "payment_collection.id", "payment_collection.amount", "payment_collection.status",
]

const loadCheckoutCart = async (query: any, cartId: string) => {
  const { data } = await query.graph({
    entity: "cart",
    fields: CHECKOUT_CART_FIELDS,
    filters: { id: cartId },
  })
  return data?.[0] as Record<string, any> | undefined
}

const ORDER_PAYMENT_FIELDS = [
  "id", "status", "payment_status", "fulfillment_status", "currency_code", "total", "subtotal", "credit_line_total", "summary.pending_difference", "metadata",
  "payment_collections.id", "payment_collections.status", "payment_collections.amount", "payment_collections.captured_amount", "payment_collections.refunded_amount",
  "payment_collections.payments.id", "payment_collections.payments.status", "payment_collections.payments.captured_at", "payment_collections.payments.amount",
  "credit_lines.id", "credit_lines.amount", "credit_lines.reference", "credit_lines.reference_id",
  "transactions.id", "transactions.amount", "transactions.reference", "transactions.reference_id",
]

const loadOrderPaymentState = async (container: any, orderId: string) => {
  const { result } = await getOrderDetailWorkflow(container).run({
    input: {
      order_id: orderId,
      fields: ORDER_PAYMENT_FIELDS,
    },
  })
  return result as Record<string, any> | undefined
}

const getOutstandingAmount = (order: Record<string, any>): number => {
  const summary = order.summary as Record<string, any> | undefined
  return Math.max(0, toNumber(summary?.pending_difference ?? 0))
}

const isPaidPaymentState = (order: Record<string, any>): boolean => ["captured", "paid"].includes(String(order.payment_status ?? ""))

const getOrderPaymentCollections = (order: Record<string, any>): Record<string, any>[] => {
  return Array.isArray(order.payment_collections) ? order.payment_collections as Record<string, any>[] : []
}

const isPaidPaymentCollection = (collection: Record<string, any>): boolean => {
  return ["paid", "captured"].includes(String(collection.status ?? ""))
}

const getPayablePaymentCollection = (order: Record<string, any>): Record<string, any> | null => {
  const collections = getOrderPaymentCollections(order)
  return collections.find((collection) => collection?.id && collection.status === "not_paid")
    ?? collections.find((collection) => collection?.id && !isPaidPaymentCollection(collection))
    ?? collections.find((collection) => collection?.id)
    ?? null
}

const hasConfirmedStoreCreditCoverage = (order: Record<string, any>): boolean => {
  const creditLines = Array.isArray(order.credit_lines) ? order.credit_lines as Record<string, any>[] : []
  return creditLines.some((line) => line.reference === "store-credit" && toNumber(line.amount) > 0)
}

const logPaymentVerificationFailure = (logger: any, cart: Record<string, any> | undefined, order: Record<string, any> | undefined) => {
  ;(logger as any).error("Wallet checkout payment status verification failed", {
    cart_id: cart?.id,
    customer_id: cart?.customer_id,
    order_id: order?.id,
    cart_total: toNumber(cart?.total),
    cart_credit_line_total: toNumber(cart?.credit_line_total),
    cart_payment_collection_id: cart?.payment_collection?.id,
    cart_credit_lines_count: cart?.credit_lines?.length ?? 0,
    order_payment_status: order?.payment_status,
    order_total: toNumber(order?.total),
    order_payment_collections_count: order?.payment_collections?.length ?? 0,
    order_payment_collections: order?.payment_collections?.map((pc: Record<string, any>) => ({
      id: pc.id,
      status: pc.status,
      amount: toNumber(pc.amount),
      captured_amount: toNumber(pc.captured_amount),
      payments_count: pc.payments?.length ?? 0,
      payments: pc.payments?.map((payment: Record<string, any>) => ({
        id: payment.id,
        amount: toNumber(payment.amount),
        status: payment.status,
        captured_at: payment.captured_at,
      })),
    })),
    order_credit_lines_count: order?.credit_lines?.length ?? 0,
  })
}

const ensureZeroPaymentCollectionForCoveredOrder = async (container: any, order: Record<string, any>): Promise<Record<string, any>> => {
  if (getOrderPaymentCollections(order).length > 0) return order
  if (getOutstandingAmount(order) > 0 || !hasConfirmedStoreCreditCoverage(order)) return order

  await createOrderPaymentCollectionWorkflow(container).run({
    input: {
      order_id: order.id,
      amount: 0,
    },
  })

  const updated = await loadOrderPaymentState(container, order.id)
  if (!updated) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سفارش ${order.id} پیدا نشد.`)
  return updated
}


type StoreCreditTransaction = Pick<ModuleAccountTransaction, "id" | "account_id" | "amount" | "type" | "reference" | "reference_id">

const isStoreCreditDebit = (tx: StoreCreditTransaction): boolean =>
  String(tx.type ?? "").toLowerCase() === "debit"

const transactionAmountMatches = (tx: StoreCreditTransaction, amount: number): boolean =>
  Math.abs(toNumber(tx.amount)) === Math.abs(amount)

const listStoreCreditAccountTransactions = async (container: any, accountId: string): Promise<StoreCreditTransaction[]> => {
  const storeCreditModule = container.resolve(STORE_CREDIT_MODULE) as IStoreCreditModuleService
  const transactions = await storeCreditModule.listAccountTransactions({ account_id: accountId })
  return transactions.map((tx) => ({
    id: tx.id,
    account_id: tx.account_id,
    amount: tx.amount,
    type: tx.type,
    reference: tx.reference,
    reference_id: tx.reference_id,
  }))
}

const findVerifiedStoreCreditDebitForCart = async (
  container: any,
  input: { account_id: string; cart_id: string; amount: number; allowMissing?: boolean }
): Promise<StoreCreditTransaction | null> => {
  const transactions = await listStoreCreditAccountTransactions(container, input.account_id)
  const matches = transactions.filter((tx) =>
    tx.account_id === input.account_id
    && tx.reference === "cart"
    && tx.reference_id === input.cart_id
    && isStoreCreditDebit(tx)
    && transactionAmountMatches(tx, input.amount)
  )

  if (matches.length > 1) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "چند تراکنش بدهکار کیف پول برای این سبد خرید پیدا شد.")
  }

  if (!matches[0] && !input.allowMissing) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "تراکنش بدهکار کیف پول برای این سبد خرید پیدا نشد.")
  }

  return matches[0] ?? null
}

const persistWalletPaymentMetadata = async (
  container: any,
  order: Record<string, any>,
  input: { account_id: string; cart_id: string; amount: number; debit?: StoreCreditTransaction | null }
) => {
  const metadata = order.metadata ?? {}
  const debit = input.debit ?? await findVerifiedStoreCreditDebitForCart(container, {
    account_id: input.account_id,
    cart_id: input.cart_id,
    amount: input.amount,
  })
  if (!debit) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "تراکنش بدهکار کیف پول برای ثبت متادیتای سفارش پیدا نشد.")
  }

  await updateOrderWorkflow(container).run({
    input: {
      id: order.id,
      metadata: {
        ...metadata,
        payment_source: "store_credit",
        store_credit_account_id: input.account_id,
        store_credit_debit_transaction_id: debit.id,
        store_credit_amount: input.amount,
        store_credit_currency_code: order.currency_code,
        store_credit_reference: debit.reference,
        store_credit_reference_id: debit.reference_id,
      },
    } as any,
  })
}

const ensureWalletOrderPaymentIsPaid = async (container: any, orderId: string, customerId: string, cart?: Record<string, any>): Promise<Record<string, any>> => {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  let order = await loadOrderPaymentState(container, orderId)
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سفارش ${orderId} پیدا نشد.`)

  if (getOutstandingAmount(order) > 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل پرداخت سفارش به طور کامل با کیف پول پوشش داده نشده است.")
  }

  if (isPaidPaymentState(order)) return order

  order = await ensureZeroPaymentCollectionForCoveredOrder(container, order)
  const collections = getOrderPaymentCollections(order)

  const paymentCollection = getPayablePaymentCollection(order)
  if (paymentCollection?.id && !isPaidPaymentCollection(paymentCollection)) {
    await markPaymentCollectionAsPaid(container).run({
      input: {
        order_id: orderId,
        payment_collection_id: paymentCollection.id,
        captured_by: customerId,
      },
    })
  }

  const updated = await loadOrderPaymentState(container, orderId)
  if (!updated) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سفارش ${orderId} پیدا نشد.`)

  ;(logger as any).debug("Wallet checkout financial state", {
    order_id: orderId,
    customer_id: customerId,
    order_total: toNumber(updated.total),
    order_credit_line_total: toNumber(updated.credit_line_total),
    order_outstanding_amount: getOutstandingAmount(updated),
    order_payment_status: updated.payment_status,
    payment_collections_count: getOrderPaymentCollections(updated).length,
    payment_collection_ids: getOrderPaymentCollections(updated).map((collection) => collection.id).filter(Boolean),
    payment_collection_statuses: getOrderPaymentCollections(updated).map((collection) => collection.status).filter(Boolean),
  })

  if (getOutstandingAmount(updated) > 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل پرداخت سفارش به طور کامل با کیف پول پوشش داده نشده است.")
  }

  if (isPaidPaymentState(updated)) {
    return updated
  }

  logPaymentVerificationFailure(logger, cart, updated)
  throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "وضعیت پرداخت سفارش با کیف پول به درستی ثبت نشد.")
}

const SIMPLE_EMAIL_REGEX = /^[a-z0-9._%-]+@[a-z0-9.-]+\.[a-z]{2,}$/

const normalizeEmail = (value: unknown): string | null => {
  if (typeof value !== "string") return null
  const email = value.trim().toLowerCase()
  if (!email || email.includes(" ") || email.includes("+") || /[^a-z0-9@._%-]/.test(email)) return null
  return SIMPLE_EMAIL_REGEX.test(email) ? email : null
}

const normalizePhoneForPlaceholder = (value: unknown): string | null => {
  if (typeof value !== "string") return null

  try {
    return normalizeIranianMobilePhone(value).replace(/\D/g, "") || null
  } catch {
    return null
  }
}

const loadCustomerContact = async (query: any, customerId: string) => {
  const { data } = await query.graph({
    entity: "customer",
    fields: ["id", "email", "phone", "metadata"],
    filters: { id: customerId },
  })
  return data?.[0] as Record<string, any> | undefined
}

const ensureCartEmailForCompletion = async (container: any, query: any, cart: Record<string, any>, customerId: string): Promise<Record<string, any>> => {
  const existingCartEmail = normalizeEmail(cart.email)
  if (existingCartEmail) return cart

  const customer = await loadCustomerContact(query, customerId)
  if (!customer) throw new MedusaError(MedusaError.Types.NOT_FOUND, `مشتری ${customerId} پیدا نشد.`)

  const customerEmail = normalizeEmail(customer.email)
  const normalizedPhone = normalizePhoneForPlaceholder(customer.phone)
  const email = customerEmail ?? (normalizedPhone ? `${normalizedPhone}@phone.local` : null)

  if (!email) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "اطلاعات تماس کاربر برای ثبت سفارش کامل نیست.")
  }

  const metadata = customerEmail
    ? cart.metadata
    : {
        ...(cart.metadata ?? {}),
        email_is_placeholder: (cart.metadata ?? {}).email_is_placeholder ?? true,
        email_placeholder_source: (cart.metadata ?? {}).email_placeholder_source ?? "phone",
        customer_auth_method: (cart.metadata ?? {}).customer_auth_method ?? "phone_otp",
      }

  await updateCartWorkflow(container).run({
    input: {
      id: cart.id,
      email,
      metadata,
    },
  })

  const updated = await loadCheckoutCart(query, cart.id)
  if (!updated) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سبد خرید ${cart.id} پیدا نشد.`)
  return updated
}

const validateCartForWalletCompletion = (cart: Record<string, any>, customerId: string) => {
  if (cart.customer_id !== customerId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "این سبد خرید متعلق به مشتری وارد شده نیست.")
  if (!cart.currency_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید واحد پولی معتبر ندارد.")
  if (!Array.isArray(cart.items) || cart.items.length === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید خالی است.")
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
      const paidOrder = await ensureWalletOrderPaymentIsPaid(container, orderId, input.customer_id, cart)
      const metadata = paidOrder.metadata ?? {}
      const accountId = typeof metadata.store_credit_account_id === "string"
        ? metadata.store_credit_account_id
        : findCurrencyWalletAccount(accounts, cart.currency_code)?.id
      const amount = toNumber(metadata.store_credit_amount || Math.abs(toNumber(paidOrder.credit_line_total || cart.credit_line_total)))
      if (accountId && amount > 0 && (!metadata.store_credit_debit_transaction_id || !metadata.store_credit_reference_id)) {
        await persistWalletPaymentMetadata(container, paidOrder, { account_id: accountId, cart_id: input.cart_id, amount })
        const metadataOrder = await loadOrderPaymentState(container, orderId)
        return new StepResponse<Output>({ success: true, cart_id: input.cart_id, order_id: orderId, order: metadataOrder ?? paidOrder, already_completed: true, wallet })
      }
      return new StepResponse<Output>({ success: true, cart_id: input.cart_id, order_id: orderId, order: paidOrder, already_completed: true, wallet })
    }
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید قبلاً تکمیل شده است.")
  }

  const cartWithEmail = await ensureCartEmailForCompletion(container, query, cart, input.customer_id)
  validateCartForWalletCompletion(cartWithEmail, input.customer_id)

  const account = findCurrencyWalletAccount(accounts, cartWithEmail.currency_code)
  if (!account) throw new MedusaError(MedusaError.Types.INVALID_DATA, "برای واحد پولی این سبد خرید حساب کیف پول پیدا نشد.")

  const existingLineIds = storeCreditLineIds(cartWithEmail)
  const payable = payableCartTotal(cartWithEmail)
  const walletAmount = payable > 0 ? payable : Math.abs(toNumber(cartWithEmail.credit_line_total))
  if (walletAmount <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ سبد خرید به درستی محاسبه نشد.")
  }
  if (payable <= 0 && existingLineIds.length === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل پرداخت سبد خرید معتبر نیست.")
  const existingDebit = await findVerifiedStoreCreditDebitForCart(container, {
    account_id: account.id,
    cart_id: cartWithEmail.id,
    amount: walletAmount,
    allowMissing: true,
  })
  if (existingDebit) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "پرداخت کیف پول برای این سبد خرید قبلاً از حساب کسر شده اما سبد تکمیل نشده است. لطفاً با پشتیبانی تماس بگیرید.")
  }

  if (toNumber(account.balance) < walletAmount) throw new MedusaError(MedusaError.Types.INVALID_DATA, "موجودی کیف پول برای پرداخت کامل این سفارش کافی نیست.")

  if (existingLineIds.length && payable > 0) {
    await deleteCartCreditLinesWorkflow(container).run({ input: { id: existingLineIds } })
    await refreshCartItemsWorkflow(container).run({ input: { cart_id: cartWithEmail.id } })
  }

  if (payable > 0) {
    await addStoreCreditsToCartWorkflow(container).run({ input: { cart_id: cartWithEmail.id, amount: payable } })
  }
  const refreshed = await loadCheckoutCart(query, cartWithEmail.id)
  if (!refreshed) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سبد خرید ${cartWithEmail.id} پیدا نشد.`)
  if (payableCartTotal(refreshed) > 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "اعتبار کیف پول مبلغ سفارش را کامل پوشش نداد.")

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  ;(logger as any).debug("Wallet checkout financial state", {
    cart_id: refreshed.id,
    customer_id: refreshed.customer_id,
    cart_total: toNumber(refreshed.total),
    cart_subtotal: toNumber(refreshed.subtotal),
    cart_credit_line_total: toNumber(refreshed.credit_line_total),
    credit_lines_count: refreshed.credit_lines?.length ?? 0,
    payment_collection_id: refreshed.payment_collection?.id,
  })

  const { errors, result } = await completeCartWorkflow(container).run({ input: { id: cartWithEmail.id }, throwOnError: false })
  if (errors?.[0]) {
    const message = (errors[0] as any)?.message ?? (errors[0] as any)?.error?.message ?? "خطا در تکمیل سفارش با کیف پول."
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, message)
  }

  const orderId = getOrderId(result) ?? await findOrderIdForCart(query, cartWithEmail.id)
  if (!orderId) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "سفارش پس از پرداخت کیف پول پیدا نشد.")

  const paidOrder = await ensureWalletOrderPaymentIsPaid(container, orderId, input.customer_id, refreshed)
  const debit = await findVerifiedStoreCreditDebitForCart(container, { account_id: account.id, cart_id: cartWithEmail.id, amount: walletAmount })
  await persistWalletPaymentMetadata(container, paidOrder, { account_id: account.id, cart_id: cartWithEmail.id, amount: walletAmount, debit })
  const metadataOrder = await loadOrderPaymentState(container, orderId)

  return new StepResponse<Output>({ success: true, cart_id: cartWithEmail.id, order_id: orderId, order: metadataOrder ?? paidOrder ?? result, already_completed: false, wallet })
})

export const completeCartWithStoreCreditWorkflow = createWorkflow("complete-cart-with-store-credit", (input: Input) => {
  const result = completeWithStoreCreditStep(input)
  return new WorkflowResponse(result)
})
