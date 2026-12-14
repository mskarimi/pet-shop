import { createHash } from "node:crypto"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError, Modules, ProductStatus, isDefined } from "@medusajs/framework/utils"
import { refetchCart } from "@medusajs/medusa/api/store/carts/helpers"
import { defaultStoreCartFields } from "@medusajs/medusa/api/store/carts/query-config"
import { deletePaymentSessionsWorkflow, refreshCartItemsWorkflow } from "@medusajs/medusa/core-flows"

import { toNumber } from "../../api/store/wallet-helpers"

export const CART_PRICE_CHANGED_MESSAGE =
  "قیمت برخی کالاها یا مبلغ قابل پرداخت سبد خرید تغییر کرده است. لطفاً مبلغ جدید را بررسی و دوباره تأیید کنید."
export const QUOTE_REVISION_REQUIRED_MESSAGE =
  "نسخه قیمت‌گذاری سبد خرید برای شروع پرداخت الزامی است."
export const PRICE_UNAVAILABLE_MESSAGE =
  "قیمت به‌روز برخی کالاهای سبد خرید در دسترس نیست."
export const CART_COMPLETED_MESSAGE =
  "سبد خرید تکمیل شده است و امکان بروزرسانی قیمت ندارد."

export const CART_QUOTE_FIELDS = [
  "id",
  "customer_id",
  "customer.has_account",
  "sales_channel_id",
  "completed_at",
  "currency_code",
  "region_id",
  "total",
  "subtotal",
  "item_total",
  "item_subtotal",
  "shipping_total",
  "discount_total",
  "tax_total",
  "credit_line_total",
  "original_total",
  "promotions.id",
  "promotions.code",
  "credit_lines.id",
  "credit_lines.amount",
  "credit_lines.reference",
  "credit_lines.reference_id",
  "items.id",
  "items.variant_id",
  "items.quantity",
  "items.unit_price",
  "items.is_custom_price",
  "items.total",
  "items.subtotal",
  "items.original_total",
  "items.adjustments.code",
  "items.adjustments.promotion_id",
  "items.adjustments.amount",
  "items.tax_lines.code",
  "items.tax_lines.rate",
  "shipping_methods.shipping_option_id",
  "shipping_methods.amount",
  "shipping_methods.total",
  "shipping_methods.subtotal",
  "shipping_methods.adjustments.code",
  "shipping_methods.adjustments.promotion_id",
  "shipping_methods.adjustments.amount",
  "shipping_methods.tax_lines.code",
  "shipping_methods.tax_lines.rate",
  "payment_collection.id",
  "payment_collection.payment_sessions.id",
  "payment_collection.payment_sessions.provider_id",
]

export const CHECKOUT_CONFLICT_LINE_ITEM_PRICING_FIELDS = [
  "items.subtotal",
  "items.original_subtotal",
  "items.tax_total",
  "items.original_tax_total",
  "items.discount_total",
  "items.discount_tax_total",
] as const

export const CONFLICT_CART_FIELDS = Array.from(
  new Set([
    ...defaultStoreCartFields,
    "items.total",
    ...CHECKOUT_CONFLICT_LINE_ITEM_PRICING_FIELDS,
    "items.product.images.*",
    "items.variant.options.*",
    "items.variant.options.option.*",
    "shipping_methods.name",
  ]),
)

type QuoteAdjustment = {
  code?: string | null
  promotion_id?: string | null
  amount?: BigNumberInput | null
}

type QuoteTaxLine = {
  code?: string | null
  rate?: BigNumberInput | null
}

type QuoteCreditLine = {
  id?: string
  amount?: BigNumberInput | null
  reference?: string | null
  reference_id?: string | null
}

type QuotePromotion = {
  id?: string
  code?: string | null
}

type QuoteItem = {
  id: string
  variant_id?: string | null
  quantity: BigNumberInput
  unit_price: BigNumberInput
  is_custom_price?: boolean | null
  total?: BigNumberInput | null
  subtotal?: BigNumberInput | null
  original_total?: BigNumberInput | null
  adjustments?: QuoteAdjustment[] | null
  tax_lines?: QuoteTaxLine[] | null
}

type QuoteShippingMethod = {
  shipping_option_id?: string | null
  amount?: BigNumberInput | null
  total?: BigNumberInput | null
  subtotal?: BigNumberInput | null
  adjustments?: QuoteAdjustment[] | null
  tax_lines?: QuoteTaxLine[] | null
}

export type CartForQuote = {
  id: string
  customer_id?: string | null
  customer?: { has_account?: boolean | null } | null
  sales_channel_id?: string | null
  completed_at?: Date | string | null
  currency_code?: string | null
  region_id?: string | null
  total?: BigNumberInput | null
  subtotal?: BigNumberInput | null
  item_total?: BigNumberInput | null
  item_subtotal?: BigNumberInput | null
  shipping_total?: BigNumberInput | null
  discount_total?: BigNumberInput | null
  tax_total?: BigNumberInput | null
  credit_line_total?: BigNumberInput | null
  original_total?: BigNumberInput | null
  promotions?: QuotePromotion[] | null
  credit_lines?: QuoteCreditLine[] | null
  items?: QuoteItem[] | null
  shipping_methods?: QuoteShippingMethod[] | null
  payment_collection?: {
    id: string
    payment_sessions?: Array<{ id: string; provider_id: string }> | null
  } | null
}

export type CartRepriceResult = {
  cart: CartForQuote
  quote_revision: string
  changed: boolean
  previous_total: number
  current_total: number
  currency_code: string
}

export type CartQuoteConflictPayload = {
  type: "conflict"
  code: "cart_price_changed"
  message: string
  cart: Record<string, unknown>
  quote_revision: string
  previous_total: number
  current_total: number
  currency_code: string
}

const decimal = (value: BigNumberInput | null | undefined) =>
  MathBN.convert(value ?? 0).toFixed()

const sortStrings = (left: string, right: string) => left.localeCompare(right)

const canonicalAdjustments = (values?: QuoteAdjustment[] | null) =>
  (values ?? [])
    .map((adj) => [adj.code ?? "", adj.promotion_id ?? "", decimal(adj.amount)] as const)
    .sort((left, right) =>
      sortStrings(left[0], right[0]) ||
      sortStrings(left[1], right[1]) ||
      sortStrings(left[2], right[2]),
    )

const canonicalTaxLines = (values?: QuoteTaxLine[] | null) =>
  (values ?? [])
    .map((tax) => [tax.code ?? "", decimal(tax.rate)] as const)
    .sort((left, right) => sortStrings(left[0], right[0]) || sortStrings(left[1], right[1]))

export function computeCartQuoteRevision(cart: CartForQuote): string {
  const payload = {
    id: cart.id,
    currency_code: (cart.currency_code ?? "").toLowerCase(),
    region_id: cart.region_id ?? null,
    totals: [
      decimal(cart.total),
      decimal(cart.subtotal),
      decimal(cart.item_total),
      decimal(cart.item_subtotal),
      decimal(cart.shipping_total),
      decimal(cart.discount_total),
      decimal(cart.tax_total),
      decimal(cart.credit_line_total),
      decimal(cart.original_total),
    ],
    promotions: (cart.promotions ?? [])
      .map((promo) => promo.code ?? promo.id ?? "")
      .sort(sortStrings),
    credit_lines: (cart.credit_lines ?? [])
      .map((line) => [line.reference ?? "", line.reference_id ?? "", decimal(line.amount)] as const)
      .sort((left, right) =>
        sortStrings(left[0], right[0]) ||
        sortStrings(left[1], right[1]) ||
        sortStrings(left[2], right[2]),
      ),
    shipping_methods: (cart.shipping_methods ?? [])
      .map((method) => [
        method.shipping_option_id ?? "",
        decimal(method.amount),
        decimal(method.total ?? method.amount),
        decimal(method.subtotal ?? method.amount),
        canonicalAdjustments(method.adjustments),
        canonicalTaxLines(method.tax_lines),
      ])
      .sort((left, right) => sortStrings(JSON.stringify(left), JSON.stringify(right))),
    items: [...(cart.items ?? [])]
      .sort((left, right) => sortStrings(left.id, right.id))
      .map((item) => [
        item.id,
        item.variant_id ?? null,
        decimal(item.quantity),
        decimal(item.unit_price),
        decimal(item.total),
        decimal(item.subtotal),
        decimal(item.original_total),
        canonicalAdjustments(item.adjustments),
        canonicalTaxLines(item.tax_lines),
      ]),
  }

  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex")
  return `cqv1_${digest}`
}

export async function loadCartForQuote(container: MedusaContainer, cartId: string): Promise<CartForQuote | undefined> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: CART_QUOTE_FIELDS,
    filters: { id: cartId },
  })
  return data?.[0] as CartForQuote | undefined
}

export function assertCartAccess(
  cart: CartForQuote | undefined,
  options: { actorId?: string | null; allowedSalesChannelIds?: string[] },
): asserts cart is CartForQuote {
  if (!cart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
  }

  if (
    options.allowedSalesChannelIds?.length &&
    cart.sales_channel_id &&
    !options.allowedSalesChannelIds.includes(cart.sales_channel_id)
  ) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
  }

  if (cart.customer_id && cart.customer?.has_account !== false) {
    if (!options.actorId) {
      throw new MedusaError(
        MedusaError.Types.UNAUTHORIZED,
        "برای بروزرسانی قیمت این سبد خرید وارد حساب کاربری شوید.",
        "cart_owner_auth_required",
      )
    }
    if (options.actorId !== cart.customer_id) {
      throw new MedusaError(
        MedusaError.Types.FORBIDDEN,
        "این سبد خرید متعلق به مشتری وارد شده نیست.",
      )
    }
  }
}

export async function hasCompletedOrderForCart(container: MedusaContainer, cartId: string): Promise<boolean> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_cart",
    fields: ["order_id"],
    filters: { cart_id: cartId },
  })
  return Boolean(data?.[0]?.order_id)
}

export async function assertCartPricesAvailable(container: MedusaContainer, cartId: string): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: carts } = await query.graph({
    entity: "cart",
    fields: [
      "id",
      "currency_code",
      "region_id",
      "customer_id",
      "region.*",
      "customer.*",
      "customer.groups.*",
      "items.id",
      "items.variant_id",
      "items.quantity",
      "items.is_custom_price",
    ],
    filters: { id: cartId },
  })

  const cart = carts?.[0] as Record<string, any> | undefined
  if (!cart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
  }

  const standardItems = (cart.items ?? []).filter(
    (item: Record<string, any>) => Boolean(item.variant_id) && item.is_custom_price !== true,
  )
  if (!standardItems.length) {
    return
  }

  const variantIds: string[] = Array.from(
    new Set(standardItems.map((item: Record<string, any>) => String(item.variant_id))),
  )
  const { data: variants } = await query.graph({
    entity: "variant",
    fields: ["id", "product.id", "product.status", "price_set.id"],
    filters: { id: variantIds },
  })

  const variantMap = new Map<string, Record<string, any>>()
  for (const variant of variants ?? []) {
    variantMap.set(variant.id, variant)
  }

  for (const variantId of variantIds) {
    const variant = variantMap.get(variantId)
    if (!variant || variant.product?.status !== ProductStatus.PUBLISHED || !variant.price_set?.id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, PRICE_UNAVAILABLE_MESSAGE, "price_unavailable")
    }
  }

  const pricingService = container.resolve(Modules.PRICING)
  const baseContext: Record<string, unknown> = {
    currency_code: cart.currency_code ?? cart.region?.currency_code,
    region_id: cart.region_id,
    customer_id: cart.customer_id,
    customer: cart.customer,
    region: cart.region,
  }

  const groups = new Map<string, { context: Record<string, unknown>; priceSetIds: string[]; items: Array<{ id: string; priceSetId: string }> }>()
  for (const item of standardItems) {
    const variant = variantMap.get(item.variant_id)!
    const priceSetId = variant.price_set.id as string
    const context = { ...baseContext, quantity: item.quantity }
    const contextKey = `qty:${String(item.quantity)}`
    const existing = groups.get(contextKey)
    if (existing) {
      existing.priceSetIds.push(priceSetId)
      existing.items.push({ id: item.id, priceSetId })
    } else {
      groups.set(contextKey, {
        context,
        priceSetIds: [priceSetId],
        items: [{ id: item.id, priceSetId }],
      })
    }
  }

  for (const group of groups.values()) {
    const uniquePriceSetIds = Array.from(new Set(group.priceSetIds))
    const calculated = await pricingService.calculatePrices(
      { id: uniquePriceSetIds },
      { context: group.context as Record<string, any> },
    )
    const priceSetMap = new Map(calculated.map((entry) => [entry.id, entry]))
    for (const entry of group.items) {
      const priceSet = priceSetMap.get(entry.priceSetId)
      const amount = priceSet?.calculated_amount
      if (!isDefined(amount) || !Number.isFinite(Number(amount))) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, PRICE_UNAVAILABLE_MESSAGE, "price_unavailable")
      }
    }
  }
}

export async function repriceCartUnderAdmissionLock(
  container: MedusaContainer,
  cartId: string,
): Promise<CartRepriceResult> {
  const beforeCart = await loadCartForQuote(container, cartId)
  if (!beforeCart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
  }

  const beforeRevision = computeCartQuoteRevision(beforeCart)
  const previousTotal = toNumber(beforeCart.total)

  await assertCartPricesAvailable(container, cartId)
  await refreshCartItemsWorkflow(container).run({
    input: {
      cart_id: cartId,
      force_refresh: true,
    },
  })

  const afterCart = await loadCartForQuote(container, cartId)
  if (!afterCart) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "سبد خرید پیدا نشد.")
  }

  const afterRevision = computeCartQuoteRevision(afterCart)
  const changed = beforeRevision !== afterRevision

  // Medusa's refreshPaymentCollectionForCartWorkflow only deletes sessions when
  // cart.raw_total != payment_collection.raw_amount. When line prices shift
  // while totals stay identical, delete stale open-cart sessions explicitly.
  if (changed && afterCart.payment_collection?.payment_sessions?.length) {
    const staleIds = afterCart.payment_collection.payment_sessions.map((session) => session.id).filter(Boolean)
    if (staleIds.length) {
      await deletePaymentSessionsWorkflow(container).run({
        input: { ids: staleIds },
      })
    }
  }

  return {
    cart: afterCart,
    quote_revision: afterRevision,
    changed,
    previous_total: previousTotal,
    current_total: toNumber(afterCart.total),
    currency_code: (afterCart.currency_code ?? "irr").toLowerCase(),
  }
}

export async function buildQuoteConflictPayload(
  container: MedusaContainer,
  input: {
    cartId: string
    reprice: CartRepriceResult
    cartFields?: string[]
  },
): Promise<CartQuoteConflictPayload> {
  const fields = input.cartFields?.length ? input.cartFields : CONFLICT_CART_FIELDS
  const cart = await refetchCart(input.cartId, container, fields)
  return {
    type: "conflict",
    code: "cart_price_changed",
    message: CART_PRICE_CHANGED_MESSAGE,
    cart: cart as Record<string, unknown>,
    quote_revision: input.reprice.quote_revision,
    previous_total: input.reprice.previous_total,
    current_total: input.reprice.current_total,
    currency_code: input.reprice.currency_code,
  }
}
