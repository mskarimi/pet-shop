import type { IPaymentModuleService, PaymentSessionDTO } from "@medusajs/framework/types"

import { MockJibimoClient } from "../mock-client"
import type { JibimoPaymentStatus } from "../types"
import { JIBIMO_PAYMENT_PROVIDER_ID, toNumberAmount } from "../utils"
import type { GatewayVerificationResult } from "./types"

const allowedStatuses = new Set<JibimoPaymentStatus>(["success", "failed", "canceled", "expired"])

export const findJibimoSessionByTrx = async (payment: IPaymentModuleService, trx: string): Promise<PaymentSessionDTO | null> => {
  const sessions = await payment.listPaymentSessions(
    { provider_id: JIBIMO_PAYMENT_PROVIDER_ID },
    { take: 100, order: { created_at: "DESC" }, relations: ["payment_collection", "payment"] } as never
  )

  return sessions.find((session) => session.data?.trx === trx) ?? null
}

export const verifyMockJibimoPayment = async (input: {
  payment: IPaymentModuleService
  trx: string
  mockStatus: string
  alreadyCompleted?: boolean
}): Promise<{ verification: GatewayVerificationResult; session: PaymentSessionDTO }> => {
  if (!input.trx || !input.trx.startsWith("mock_jibimo_trx_")) {
    throw new Error("Invalid mock Jibimo transaction id")
  }

  if (!allowedStatuses.has(input.mockStatus as JibimoPaymentStatus)) {
    throw new Error("Invalid mock Jibimo status")
  }

  const session = await findJibimoSessionByTrx(input.payment, input.trx)
  if (!session) {
    throw new Error("Mock Jibimo payment session was not found")
  }

  const amount = toNumberAmount(session.amount)
  const cartId = typeof session.data?.cart_id === "string" ? session.data.cart_id : undefined
  const metadata = session.data?.metadata && typeof session.data.metadata === "object" ? session.data.metadata as Record<string, unknown> : undefined
  const purpose = typeof metadata?.purpose === "string" ? metadata.purpose : undefined
  if (!cartId && purpose !== "wallet_top_up") {
    throw new Error("Mock Jibimo transaction is missing cart metadata")
  }

  const client = new MockJibimoClient({ backendPublicUrl: process.env.BACKEND_PUBLIC_URL ?? "http://localhost:9000" })
  const verify = await client.verifyPayment({
    trx: input.trx,
    amount,
    mockStatus: input.mockStatus as JibimoPaymentStatus,
    alreadyVerified: input.alreadyCompleted,
    reference: typeof session.data?.reference === "string" ? session.data.reference : undefined,
    currencyCode: session.currency_code,
    metadata,
  })

  return {
    session,
    verification: {
      success: verify.success,
      gateway: "jibimo",
      mode: "mock",
      transactionId: input.trx,
      providerReference: verify.referenceId,
      reference: verify.reference,
      amount: verify.amount ?? amount,
      currencyCode: verify.currencyCode ?? session.currency_code,
      cartId: cartId ?? "",
      customerId: typeof session.data?.customer_id === "string" ? session.data.customer_id : undefined,
      paymentCollectionId: typeof session.payment_collection_id === "string" ? session.payment_collection_id : undefined,
      paymentSessionId: session.id,
      raw: verify.rawResponse,
      failureReason: verify.success ? undefined : verify.status,
    },
  }
}
