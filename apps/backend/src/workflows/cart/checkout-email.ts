import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { updateCartWorkflow } from "@medusajs/medusa/core-flows"
import { normalizeIranianMobilePhone } from "../../modules/otp-auth/phone"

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

export async function ensureCheckoutEmail(container: MedusaContainer, query: any, cart: { id: string; email?: unknown; metadata?: Record<string, unknown> | null }, customerId: string): Promise<boolean> {
  const existingCartEmail = normalizeEmail(cart.email)
  if (existingCartEmail) return false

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

  return true
}
