import { AsyncLocalStorage } from "node:async_hooks"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { CHECKOUT_ADMISSION_MODULE } from "../../modules/checkout-admission"
import type CheckoutAdmissionService from "../../modules/checkout-admission/service"

export const checkoutOwner = new AsyncLocalStorage<{ id: string; method: "sep" | "wallet" }>()

export function checkoutAdmissions(container: MedusaContainer) {
  return container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
}

export function canRetrySepLinkRequest(evidence: {
  operation?: unknown
  outcome?: unknown
  http_status?: unknown
  failure_category?: unknown
  request_not_sent?: unknown
}) {
  if (evidence.operation !== "request") return false
  if (evidence.outcome === "rejected") {
    return evidence.http_status === 401 || evidence.http_status === 403
  }
  return (
    evidence.request_not_sent === true ||
    evidence.failure_category === "timeout" ||
    evidence.failure_category === "invalid_response" ||
    evidence.http_status === 400 ||
    evidence.http_status === 422
  )
}

// Call under the cart admission lock. A completed creation failure can release
// the cart only when no gateway link or financial state was recorded.
export async function activeCheckoutForMutation(container: MedusaContainer, cartId: string) {
  const admissions = checkoutAdmissions(container)
  const attempt = await admissions.activeForCart(cartId)
  const evidence = attempt?.gateway_evidence
  if (
    attempt?.method === "sep" && attempt.status === "review" &&
    !attempt.gateway_transaction_id && !attempt.gateway_link && !attempt.payment_session_id &&
    !attempt.verified_at && !attempt.payment_id && !attempt.order_id &&
    !attempt.callback_received_at && !attempt.gateway_disputed_at &&
    evidence && canRetrySepLinkRequest(evidence)
  ) {
    await admissions.updateCheckoutAdmissions({
      id: attempt.id, status: "released", active: false, next_check_at: null,
    })
    return undefined
  }
  return attempt
}

export const PAYMENT_IN_PROGRESS_MESSAGE = "پرداخت این سبد خرید در حال بررسی است. پس از مشخص شدن نتیجه می‌توانید دوباره اقدام کنید."

export function withCartAdmission<T>(container: MedusaContainer, cartId: string, run: () => Promise<T>) {
  // Medusa core workflows independently acquire the raw cart ID.
  return container.resolve(Modules.LOCKING).execute(`checkout-admission:${cartId}`, run, { timeout: 15 })
}

export function paymentInProgress() {
  return new MedusaError(MedusaError.Types.CONFLICT, PAYMENT_IN_PROGRESS_MESSAGE)
}
