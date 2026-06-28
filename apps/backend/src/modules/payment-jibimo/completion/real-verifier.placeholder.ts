import type { GatewayVerificationResult } from "./types"

export type RealJibimoCallbackPayload = Record<string, unknown>

export const verifyRealJibimoPayment = async (_payload: RealJibimoCallbackPayload): Promise<GatewayVerificationResult> => {
  // Future integration point: call Jibimo's real verify API here, validate the
  // provider signature/status/amount, then return the same normalized shape used
  // by the mock verifier so the shared completion pipeline can be reused safely.
  throw new Error("Real Jibimo verification is not implemented yet")
}
