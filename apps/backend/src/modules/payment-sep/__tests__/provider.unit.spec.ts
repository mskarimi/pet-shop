import { PaymentSessionStatus } from "@medusajs/framework/utils"
import { checkoutOwner } from "../../../workflows/cart/admission"
import SepPaymentProvider from "../provider"

const owner = { id: "ckad_verified", method: "sep" } as const
const sessionId = "payses_verified"
const attempt = {
  id: owner.id,
  active: true,
  method: "sep",
  status: "verified",
  payment_session_id: sessionId,
  payment_collection_id: "paycol_verified",
  gateway_transaction_id: "jibimo-fixture",
  verified_at: new Date(),
  currency_code: "irr",
  amount: 50_000,
  verified_amount: 50_000,
}

const authorizeInput = {
  context: { idempotency_key: sessionId },
  data: { sep_attempt_id: owner.id, verify_status: "success", verified_at: new Date().toISOString() },
}

const setup = (persisted: Record<string, unknown>) => {
  const retrieveCheckoutAdmission = jest.fn().mockResolvedValue(persisted)
  return new SepPaymentProvider({ checkoutAdmission: { retrieveCheckoutAdmission } })
}

describe("SEP provider authorization", () => {
  it("requires the server-side workflow context", async () => {
    const provider = setup(attempt)
    await expect(provider.authorizePayment(authorizeInput)).rejects.toThrow()
  })

  it.each([
    { status: "reserved", verified_amount: null, verified_at: null },
    { payment_session_id: "payses_other" },
    { verified_amount: 49_999 },
    { gateway_transaction_id: null },
  ])("ignores caller-supplied verification when stored evidence is %j", async (override) => {
    const provider = setup({ ...attempt, ...override })
    await expect(checkoutOwner.run(owner, () => provider.authorizePayment(authorizeInput))).rejects.toThrow()
  })

  it("authorizes the exact proof without marking it captured or retaining caller data", async () => {
    const provider = setup(attempt)
    await expect(checkoutOwner.run(owner, () => provider.authorizePayment(authorizeInput))).resolves.toEqual({
      status: PaymentSessionStatus.AUTHORIZED,
      data: { sep_attempt_id: owner.id },
    })
  })

  it("rejects refunds and capture without an exact recorded order and payment", async () => {
    const provider = setup(attempt)
    await expect(provider.refundPayment()).rejects.toThrow()
    await expect(checkoutOwner.run(owner, () => provider.capturePayment(authorizeInput))).rejects.toThrow()
  })
})
