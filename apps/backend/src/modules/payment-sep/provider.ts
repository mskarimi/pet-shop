import { AbstractPaymentProvider, MathBN, MedusaError, PaymentActions, PaymentSessionStatus } from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput, CancelPaymentInput, CapturePaymentInput, DeletePaymentInput,
  GetPaymentStatusInput, InitiatePaymentInput, ProviderWebhookPayload, RetrievePaymentInput,
  UpdatePaymentInput,
} from "@medusajs/framework/types"
import type CheckoutAdmissionService from "../checkout-admission/service"
import { checkoutOwner } from "../../workflows/cart/admission"

const denied = () => new MedusaError(MedusaError.Types.NOT_ALLOWED, "عملیات پرداخت سپ مجاز نیست.")

export default class SepPaymentProvider extends AbstractPaymentProvider {
  static identifier = "sep"

  constructor(private readonly dependencies: {
    checkoutAdmission: Pick<CheckoutAdmissionService, "retrieveCheckoutAdmission">
  }) {
    super(dependencies, {})
  }

  async initiatePayment(input: InitiatePaymentInput) {
    const owner = checkoutOwner.getStore()
    if (owner?.method !== "sep") throw denied()
    const attempt = await this.dependencies.checkoutAdmission.retrieveCheckoutAdmission(owner.id)
    const sessionId = input.context?.idempotency_key
    if (
      !attempt.active || attempt.method !== "sep" || !["reserved", "verified"].includes(attempt.status)
      || attempt.payment_session_id || !attempt.payment_collection_id || !attempt.purchase_snapshot
      || typeof sessionId !== "string" || sessionId !== input.data?.session_id
      || input.currency_code !== "irr" || !attempt.amount || !MathBN.eq(input.amount, attempt.amount)
    ) throw denied()

    return {
      id: attempt.id,
      status: PaymentSessionStatus.REQUIRES_MORE,
      data: { sep_attempt_id: attempt.id },
    }
  }

  async authorizePayment(input: AuthorizePaymentInput) {
    const owner = checkoutOwner.getStore()
    if (owner?.method !== "sep" || input.data?.sep_attempt_id !== owner.id) throw denied()
    const attempt = await this.dependencies.checkoutAdmission.retrieveCheckoutAdmission(owner.id)
    if (
      !attempt.active || attempt.method !== "sep" || attempt.status !== "verified"
      || !attempt.payment_session_id || attempt.payment_session_id !== input.context?.idempotency_key
      || !attempt.payment_collection_id || !attempt.gateway_transaction_id || !attempt.verified_at
      || attempt.currency_code !== "irr" || !attempt.amount || !attempt.verified_amount
      || !MathBN.eq(attempt.amount, attempt.verified_amount)
    ) throw denied()

    return { status: PaymentSessionStatus.AUTHORIZED, data: { sep_attempt_id: attempt.id } }
  }

  async capturePayment(input: CapturePaymentInput) {
    const owner = checkoutOwner.getStore()
    if (owner?.method !== "sep" || input.data?.sep_attempt_id !== owner.id) throw denied()
    const attempt = await this.dependencies.checkoutAdmission.retrieveCheckoutAdmission(owner.id)
    if (!attempt.active || attempt.status !== "verified" || !attempt.order_id || !attempt.payment_id) throw denied()
    return { data: { sep_attempt_id: attempt.id } }
  }

  async getPaymentStatus(_input: GetPaymentStatusInput) {
    return { status: PaymentSessionStatus.REQUIRES_MORE }
  }

  async updatePayment(_input: UpdatePaymentInput): Promise<never> {
    throw denied()
  }

  async deletePayment(input: DeletePaymentInput) {
    return { data: input.data ?? {} }
  }

  async cancelPayment(input: CancelPaymentInput) {
    return { data: input.data ?? {} }
  }

  async retrievePayment(input: RetrievePaymentInput) {
    return { data: input.data ?? {} }
  }

  async refundPayment(): Promise<never> {
    throw denied()
  }

  async getWebhookActionAndData(_payload: ProviderWebhookPayload["payload"]) {
    return { action: PaymentActions.NOT_SUPPORTED }
  }
}
