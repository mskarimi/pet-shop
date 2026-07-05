import { buildMockGatewayUrl, createMockTrx } from "./utils"
import type { JibimoClient, JibimoRequestPaymentInput, JibimoRequestPaymentResult, JibimoVerifyPaymentInput, JibimoVerifyPaymentResult, JibimoPaymentStatus } from "./types"

export type StoredMockJibimoTransaction = {
  trx: string
  amount: number
  currencyCode: string
  reference?: string
  returnUrl: string
  callbackUrl: string
  status: JibimoPaymentStatus
  metadata?: Record<string, unknown>
  purpose?: string
  rawResponse?: unknown
  createdAt: string
  updatedAt: string
}

const mockTransactions = new Map<string, StoredMockJibimoTransaction>()

export const findMockJibimoTransaction = (trx: string): StoredMockJibimoTransaction | undefined => mockTransactions.get(trx)

export const updateMockJibimoTransactionStatus = (trx: string, status: JibimoPaymentStatus): StoredMockJibimoTransaction | undefined => {
  const transaction = mockTransactions.get(trx)
  if (!transaction) return undefined

  const updated = { ...transaction, status, updatedAt: new Date().toISOString() }
  mockTransactions.set(trx, updated)
  return updated
}

export class MockJibimoClient implements JibimoClient {
  constructor(private readonly options: { backendPublicUrl: string }) {}

  async requestPayment(input: JibimoRequestPaymentInput): Promise<JibimoRequestPaymentResult> {
    const trx = createMockTrx(`${input.reference ?? ""}:${input.paymentSessionId ?? ""}:${input.cartId ?? ""}:${input.amount}:${Date.now()}`)
    const link = buildMockGatewayUrl(this.options.backendPublicUrl, trx)
    const returnUrl = input.returnUrl ?? input.callbackUrl
    const rawResponse = { mock: true, trx, link, amount: input.amount, currencyCode: input.currencyCode, reference: input.reference, returnUrl, metadata: input.metadata }
    const now = new Date().toISOString()

    mockTransactions.set(trx, {
      trx,
      amount: input.amount,
      currencyCode: input.currencyCode,
      reference: input.reference,
      returnUrl,
      callbackUrl: input.callbackUrl,
      status: "pending",
      metadata: input.metadata,
      purpose: typeof input.metadata?.purpose === "string" ? input.metadata.purpose : undefined,
      rawResponse,
      createdAt: now,
      updatedAt: now,
    })

    return {
      trx,
      link,
      amount: input.amount,
      currencyCode: input.currencyCode,
      reference: input.reference,
      metadata: input.metadata,
      rawResponse,
    }
  }

  async verifyPayment(input: JibimoVerifyPaymentInput): Promise<JibimoVerifyPaymentResult> {
    const status = input.alreadyVerified ? "success" : input.mockStatus ?? "pending"
    const stateCodes = { success: input.alreadyVerified ? 101 : 100, failed: -4, canceled: -3, expired: -7, pending: 0 } as const
    updateMockJibimoTransactionStatus(input.trx, status)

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
