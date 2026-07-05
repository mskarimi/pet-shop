import { buildMockGatewayUrl, createMockTrx } from "./utils"
import type { JibimoClient, JibimoRequestPaymentInput, JibimoRequestPaymentResult, JibimoVerifyPaymentInput, JibimoVerifyPaymentResult } from "./types"

export class MockJibimoClient implements JibimoClient {
  constructor(private readonly options: { backendPublicUrl: string }) {}

  async requestPayment(input: JibimoRequestPaymentInput): Promise<JibimoRequestPaymentResult> {
    const trx = createMockTrx(`${input.reference ?? ""}:${input.paymentSessionId ?? ""}:${input.cartId ?? ""}:${input.amount}:${Date.now()}`)
    const link = buildMockGatewayUrl(this.options.backendPublicUrl, trx)

    return {
      trx,
      link,
      amount: input.amount,
      currencyCode: input.currencyCode,
      reference: input.reference,
      metadata: input.metadata,
      rawResponse: { mock: true, trx, link, amount: input.amount, currencyCode: input.currencyCode, reference: input.reference, returnUrl: input.returnUrl ?? input.callbackUrl, metadata: input.metadata },
    }
  }

  async verifyPayment(input: JibimoVerifyPaymentInput): Promise<JibimoVerifyPaymentResult> {
    const status = input.alreadyVerified ? "success" : input.mockStatus ?? "pending"
    const stateCodes = { success: input.alreadyVerified ? 101 : 100, failed: -4, canceled: -3, expired: -7, pending: 0 } as const

    return {
      success: status === "success",
      stateCode: stateCodes[status],
      status,
      referenceId: status === "success" ? `mock_ref_${input.trx.slice(-8)}` : undefined,
      trackingId: input.trx,
      traceNumber: status === "success" ? `mock_trace_${input.trx.slice(-8)}` : undefined,
      rrn: status === "success" ? `mock_rrn_${input.trx.slice(-8)}` : undefined,
      amount: input.amount,
      currencyCode: input.currencyCode,
      reference: input.reference,
      metadata: input.metadata,
      rawResponse: { mock: true, status, amount: input.amount, currencyCode: input.currencyCode, reference: input.reference, metadata: input.metadata },
    }
  }
}
