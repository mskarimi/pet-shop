import { ContainerRegistrationKeys, MathBN } from "@medusajs/framework/utils"
import type { BigNumberInput, MedusaContainer } from "@medusajs/framework/types"

const cartFields = [
  "id", "customer_id", "completed_at", "currency_code", "email", "region_id", "total", "metadata",
  "shipping_address.*", "billing_address.*", "promotions.id", "credit_lines.*",
  "items.id", "items.variant_id", "items.quantity", "items.unit_price",
  "items.adjustments.id", "items.adjustments.amount", "items.tax_lines.id", "items.tax_lines.rate",
  "shipping_methods.id", "shipping_methods.shipping_option_id", "shipping_methods.amount",
  "shipping_methods.adjustments.id", "shipping_methods.adjustments.amount",
  "shipping_methods.tax_lines.id", "shipping_methods.tax_lines.rate",
  "payment_collection.id", "payment_collection.payment_sessions.id", "payment_collection.payment_sessions.provider_id",
  "payment_collection.payment_sessions.currency_code", "payment_collection.payment_sessions.amount",
]

type Adjustment = { id: string; amount: BigNumberInput }
type TaxLine = { id: string; rate: BigNumberInput }

type Destination = Partial<Record<typeof destinationFields[number], string | null>>

type SepCart = {
  id: string
  customer_id: string
  completed_at: Date | null
  currency_code: string
  email: string | null
  region_id: string
  total: BigNumberInput
  metadata?: Record<string, unknown> | null
  items: Array<{
    id: string
    variant_id: string | null
    quantity: BigNumberInput
    unit_price: BigNumberInput
    adjustments?: Adjustment[]
    tax_lines?: TaxLine[]
  }>
  shipping_address?: Destination | null
  billing_address?: Destination | null
  credit_lines?: { id: string; amount: BigNumberInput }[]
  promotions?: { id: string }[]
  shipping_methods: Array<{
    id: string
    shipping_option_id: string | null
    amount: BigNumberInput
    adjustments?: Adjustment[]
    tax_lines?: TaxLine[]
  }>
  payment_collection?: {
    id: string
    payment_sessions?: {
      id: string
      provider_id: string
      currency_code: string
      amount: BigNumberInput
    }[]
  }
}

const destinationFields = [
  "id", "first_name", "last_name", "company", "address_1", "address_2",
  "city", "country_code", "province", "postal_code", "phone",
] as const
const destination = (value?: Destination | null) => value
  ? destinationFields.map((key) => value[key] ?? null)
  : null

const decimal = (value: BigNumberInput) => MathBN.convert(value).toFixed()
const byId = <T extends { id: string }>(values: T[] = []): T[] =>
  [...values].sort((a, b) => a.id.localeCompare(b.id))
const adjustments = (values?: Adjustment[]) => byId(values).map((value) => [value.id, decimal(value.amount)])
const taxLines = (values?: TaxLine[]) => byId(values).map((value) => [value.id, decimal(value.rate)])

export async function loadSepCart(container: MedusaContainer, cartId: string): Promise<SepCart | undefined> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "cart", fields: cartFields, filters: { id: cartId } })
  return data[0] as SepCart | undefined
}

export function sepPurchaseSnapshot(cart: SepCart): Record<string, unknown> {
  return {
    // Keep field positions stable across PostgreSQL JSONB round trips.
    details: [
      cart.customer_id, cart.email, cart.region_id, cart.currency_code, decimal(cart.total),
      destination(cart.shipping_address), destination(cart.billing_address),
      byId(cart.promotions).map(({ id }) => id),
      byId(cart.credit_lines).map((value) => [value.id, decimal(value.amount)]),
      byId(cart.shipping_methods).map((method) => [
        method.id, method.shipping_option_id, decimal(method.amount),
        adjustments(method.adjustments), taxLines(method.tax_lines),
      ]),
      byId(cart.items).map((item) => [
        item.id, item.variant_id, decimal(item.quantity), decimal(item.unit_price),
        adjustments(item.adjustments), taxLines(item.tax_lines),
      ]),
    ],
  }
}

export function matchesPurchaseSnapshot(cart: SepCart, stored: Record<string, unknown> | null) {
  return Array.isArray(stored?.details)
    && JSON.stringify(stored.details) === JSON.stringify(sepPurchaseSnapshot(cart).details)
}
