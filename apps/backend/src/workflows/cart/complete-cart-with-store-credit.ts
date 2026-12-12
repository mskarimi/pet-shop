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
  updateOrderWorkflow,
} from "@medusajs/medusa/core-flows"

import {
  listWalletAccounts,
  normalizeWallet,
  payableCartTotal,
  STORE_CREDIT_MODULE,
  storeCreditLineIds,
  toNumber,
} from "../../api/store/wallet-helpers"
import { ensureCheckoutEmail } from "./checkout-email"
import { withCustomerWallet } from "../../modules/wallet-top-up/wallet-lock"
import { readCompletedCheckout } from "./completed-checkout"
import { activeCheckoutForMutation, checkoutAdmissions, checkoutOwner, paymentInProgress, withCartAdmission } from "./admission"
import {
  buildQuoteConflictPayload,
  type CartQuoteConflictPayload,
  computeCartQuoteRevision,
  loadCartForQuote,
  QUOTE_REVISION_REQUIRED_MESSAGE,
  repriceCartUnderAdmissionLock,
} from "./cart-quote"

type Input = { cart_id: string; customer_id: string; reason?: string; quote_revision?: string; cart_fields?: string[] }

type Output = {
  success: boolean
  checkout_outcome?: Awaited<ReturnType<typeof readCompletedCheckout>>
  quote_conflict?: CartQuoteConflictPayload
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

const validateCartForWalletCompletion = (cart: Record<string, any>, customerId: string) => {
  if (cart.customer_id !== customerId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "این سبد خرید متعلق به مشتری وارد شده نیست.")
  if (!cart.currency_code) throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید واحد پولی معتبر ندارد.")
  if (!Array.isArray(cart.items) || cart.items.length === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "سبد خرید خالی است.")
  if (!cart.shipping_address?.id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "آدرس ارسال سبد خرید کامل نیست.")
  if (!Array.isArray(cart.shipping_methods) || cart.shipping_methods.length === 0) throw new MedusaError(MedusaError.Types.INVALID_DATA, "روش ارسال برای سبد خرید انتخاب نشده است.")
}

const completeWithStoreCreditStep = createStep("complete-cart-with-store-credit-step", async (input: Input, { container }) => {
  const query = container.resolve("query") as any
  const admissions = checkoutAdmissions(container)
  const checkout = await withCartAdmission(container, input.cart_id, async () => {
    const cart = await loadCheckoutCart(query, input.cart_id)
    if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
    if (cart.customer_id !== input.customer_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "این سبد خرید متعلق به مشتری وارد شده نیست.")
    }

    const orderId = await findOrderIdForCart(query, input.cart_id)
    if (cart.completed_at || orderId) {
      const accounts = await listWalletAccounts(container, input.customer_id)
      return { completed: true, orderId, currency: cart.currency_code, wallet: normalizeWallet(accounts, cart.currency_code) } as const
    }
    if (await activeCheckoutForMutation(container, input.cart_id)) throw paymentInProgress()

    validateCartForWalletCompletion(cart, input.customer_id)
    if (cart.currency_code !== "irr") throw new MedusaError(MedusaError.Types.INVALID_DATA, "واحد پولی باید ریال باشد.")
    if ((cart.credit_lines ?? []).some((line: { reference: string }) => line.reference !== "store-credit")) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "پرداخت ترکیبی با کیف پول پشتیبانی نمی‌شود.")
    }

    const quoteRevision = input.quote_revision?.trim()
    if (!quoteRevision) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, QUOTE_REVISION_REQUIRED_MESSAGE, "quote_revision_required")
    }

    await ensureCheckoutEmail(container, query, { id: cart.id, email: cart.email, metadata: cart.metadata }, input.customer_id)
    const reprice = await repriceCartUnderAdmissionLock(container, cart.id)
    const repricedCart = await loadCheckoutCart(query, input.cart_id)
    if (!repricedCart) throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
    validateCartForWalletCompletion(repricedCart, input.customer_id)

    if (reprice.quote_revision !== quoteRevision) {
      const quote_conflict = await buildQuoteConflictPayload(container, {
        cartId: cart.id,
        reprice,
        cartFields: input.cart_fields,
      })
      return { completed: false, conflict: true, quote_conflict } as const
    }

    const admission = await admissions.createCheckoutAdmissions({
      cart_id: input.cart_id, customer_id: input.customer_id, currency_code: "irr",
      method: "wallet", status: "reserved",
    })
    return { completed: false, conflict: false, cart: repricedCart, admission, quoteRevision } as const
  })

  if (checkout.completed) {
    const outcome = await readCompletedCheckout(container, {
      cart_id: input.cart_id, customer_id: input.customer_id, order_id: checkout.orderId,
      currency_code: checkout.currency,
    })
    const confirmedWallet = outcome.status === "confirmed" && outcome.method === "wallet"
    const order = confirmedWallet && checkout.orderId ? await loadOrderPaymentState(container, checkout.orderId) : null
    return new StepResponse<Output>({
      success: confirmedWallet, cart_id: input.cart_id, order_id: checkout.orderId, order: order ?? null,
      already_completed: true, wallet: checkout.wallet, checkout_outcome: outcome,
    })
  }

  if (checkout.conflict) {
    const accounts = await listWalletAccounts(container, input.customer_id)
    return new StepResponse<Output>({
      success: false,
      quote_conflict: checkout.quote_conflict,
      cart_id: input.cart_id,
      order_id: null,
      order: null,
      already_completed: false,
      wallet: normalizeWallet(accounts, checkout.quote_conflict.currency_code),
    })
  }

  const { admission, cart, quoteRevision } = checkout
  let mayRelease = false
  try {
    return await withCustomerWallet(container, input.customer_id, admission.currency_code, async () => {
      const storeCredit = container.resolve<IStoreCreditModuleService>(STORE_CREDIT_MODULE)
      const [account] = await storeCredit.listStoreCreditAccounts({
        customer_id: input.customer_id, currency_code: admission.currency_code,
      }, { take: 1 })
      if (!account) {
        mayRelease = storeCreditLineIds(cart).length === 0
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "برای واحد پولی این سبد خرید حساب کیف پول پیدا نشد.")
      }
      const entries = await listStoreCreditAccountTransactions(container, account.id)
      if (entries.some((tx) => tx.reference === "cart" && tx.reference_id === cart.id && isStoreCreditDebit(tx))) {
        mayRelease = false
        throw paymentInProgress()
      }
      const stats = await storeCredit.retrieveAccountStats({ account_id: account.id })
      mayRelease = storeCreditLineIds(cart).length === 0
      const emailUpdated = await ensureCheckoutEmail(container, query, { id: cart.id, email: cart.email, metadata: cart.metadata }, input.customer_id)
      const cartWithEmail = emailUpdated ? await loadCheckoutCart(query, cart.id) : cart
      if (!cartWithEmail) throw new MedusaError(MedusaError.Types.NOT_FOUND, `سبد خرید ${cart.id} پیدا نشد.`)
      const existingLineIds = storeCreditLineIds(cartWithEmail)
      let payableCart = cartWithEmail
      if (existingLineIds.length) {
        mayRelease = false
        const previousTotal = toNumber(cartWithEmail.total)
        await deleteCartCreditLinesWorkflow(container).run({ input: { id: existingLineIds } })
        await refreshCartItemsWorkflow(container).run({ input: { cart_id: cartWithEmail.id, force_refresh: true } })
        const refreshed = await loadCheckoutCart(query, cartWithEmail.id)
        if (!refreshed || refreshed.credit_lines?.length) throw paymentInProgress()
        const refreshedQuoteCart = await loadCartForQuote(container, cartWithEmail.id)
        if (refreshedQuoteCart && computeCartQuoteRevision(refreshedQuoteCart) !== quoteRevision) {
          const quote_conflict = await buildQuoteConflictPayload(container, {
            cartId: cartWithEmail.id,
            reprice: {
              cart: refreshedQuoteCart,
              quote_revision: computeCartQuoteRevision(refreshedQuoteCart),
              changed: true,
              previous_total: previousTotal,
              current_total: toNumber(refreshedQuoteCart.total),
              currency_code: (refreshedQuoteCart.currency_code ?? "irr").toLowerCase(),
            },
            cartFields: input.cart_fields,
          })
          await admissions.updateCheckoutAdmissions({ id: admission.id, status: "released", active: false })
          return new StepResponse<Output>({
            success: false,
            quote_conflict,
            cart_id: cartWithEmail.id,
            order_id: null,
            order: null,
            already_completed: false,
            wallet: normalizeWallet(await listWalletAccounts(container, input.customer_id), cart.currency_code),
          })
        }
        payableCart = refreshed
        mayRelease = true
      }

      const walletAmount = payableCartTotal(payableCart)
      if (!Number.isSafeInteger(walletAmount) || walletAmount <= 0) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "مبلغ قابل پرداخت سبد خرید معتبر نیست.")
      }
      if (toNumber(stats.balance) < walletAmount) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, "موجودی کیف پول برای پرداخت کامل این سفارش کافی نیست.")
      }
      mayRelease = false
      await admissions.updateCheckoutAdmissions({ id: admission.id, amount: walletAmount, wallet_account_id: account.id })
      await addStoreCreditsToCartWorkflow(container).run({ input: { cart_id: cartWithEmail.id, amount: walletAmount } })
      const refreshed = await loadCheckoutCart(query, cartWithEmail.id)
      const lines = refreshed?.credit_lines ?? []
      if (
        !refreshed || toNumber(refreshed.total) !== 0 || lines.length !== 1
        || lines[0].reference !== "store-credit" || lines[0].reference_id !== account.id
        || toNumber(lines[0].amount) !== walletAmount
      ) throw new MedusaError(MedusaError.Types.INVALID_DATA, "اعتبار کیف پول مبلغ سفارش را کامل پوشش نداد.")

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

      const { errors, result } = await checkoutOwner.run({ id: admission.id, method: "wallet" }, () =>
        completeCartWorkflow(container).run({ input: { id: cartWithEmail.id }, throwOnError: false }),
      )
      if (errors?.[0]) {
        const message = (errors[0] as any)?.message ?? (errors[0] as any)?.error?.message ?? "خطا در تکمیل سفارش با کیف پول."
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, message)
      }

      const orderId = getOrderId(result) ?? await findOrderIdForCart(query, cartWithEmail.id)
      if (!orderId) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "سفارش پس از پرداخت کیف پول پیدا نشد.")

      const debit = await findVerifiedStoreCreditDebitForCart(container, { account_id: account.id, cart_id: cartWithEmail.id, amount: walletAmount })
      const paidOrder = await ensureWalletOrderPaymentIsPaid(container, orderId, input.customer_id, refreshed)
      await persistWalletPaymentMetadata(container, paidOrder, { account_id: account.id, cart_id: cartWithEmail.id, amount: walletAmount, debit })
      const metadataOrder = await loadOrderPaymentState(container, orderId)

      const wallet = normalizeWallet(await listWalletAccounts(container, input.customer_id), cart.currency_code)
      await admissions.updateCheckoutAdmissions({ id: admission.id, order_id: orderId, status: "applied", active: false })
      return new StepResponse<Output>({ success: true, cart_id: cartWithEmail.id, order_id: orderId, order: metadataOrder ?? paidOrder ?? result, already_completed: false, wallet })
    })
  } catch (error) {
    await admissions.updateCheckoutAdmissions(mayRelease
      ? { id: admission.id, status: "released", active: false }
      : { id: admission.id, status: "review" })
    throw error
  }
})

export const completeCartWithStoreCreditWorkflow = createWorkflow("complete-cart-with-store-credit", (input: Input) => {
  const result = completeWithStoreCreditStep(input)
  return new WorkflowResponse(result)
})
