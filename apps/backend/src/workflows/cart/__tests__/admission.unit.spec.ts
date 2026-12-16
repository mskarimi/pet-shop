import type { MedusaContainer } from "@medusajs/framework/types"
import { activeCheckoutForMutation } from "../admission"

const refusal = { operation: "request", outcome: "rejected", http_status: 401 }
const review = { id: "ckad_test", method: "sep", status: "review", gateway_evidence: refusal }

function mockContainer(attempt: Record<string, unknown>) {
  const updateCheckoutAdmissions = jest.fn().mockResolvedValue(undefined)
  const container = {
    resolve: () => ({ activeForCart: jest.fn().mockResolvedValue(attempt), updateCheckoutAdmissions }),
  } as unknown as MedusaContainer
  return { container, updateCheckoutAdmissions }
}

it.each([401, 403])("releases a held cart after gateway refusal %s", async (http_status) => {
  const { container, updateCheckoutAdmissions } = mockContainer({
    ...review, gateway_evidence: { ...refusal, http_status },
  })
  await expect(activeCheckoutForMutation(container, "cart_test")).resolves.toBeUndefined()
  expect(updateCheckoutAdmissions).toHaveBeenCalledWith({
    id: review.id, status: "released", active: false, next_check_at: null,
  })
})

const unknownCreation = {
  ...review,
  gateway_evidence: { operation: "request", outcome: "unknown", http_status: null },
}

it.each([
  { request_not_sent: true, http_status: null },
  { failure_category: "timeout", http_status: null },
  { failure_category: "invalid_response", http_status: 200 },
  { http_status: 400 },
  { http_status: 422 },
])("releases an unpublished link after definitive creation failure %j", async (fields) => {
  const { container, updateCheckoutAdmissions } = mockContainer({
    ...unknownCreation, gateway_evidence: { ...unknownCreation.gateway_evidence, ...fields },
  })
  await expect(activeCheckoutForMutation(container, "cart_test")).resolves.toBeUndefined()
  expect(updateCheckoutAdmissions).toHaveBeenCalledWith(
    expect.objectContaining({ status: "released", active: false }),
  )
})

it.each([null, 503])("preserves an unknown creation hold without definitive failure for HTTP status %s", async (http_status) => {
  const attempt = {
    ...unknownCreation,
    gateway_evidence: { ...unknownCreation.gateway_evidence, http_status },
  }
  const { container, updateCheckoutAdmissions } = mockContainer(attempt)
  await expect(activeCheckoutForMutation(container, "cart_test")).resolves.toBe(attempt)
  expect(updateCheckoutAdmissions).not.toHaveBeenCalled()
})

it.each([
  { ...unknownCreation, status: "reserved" },
  { ...unknownCreation, gateway_transaction_id: "trx_test" },
  { ...unknownCreation, gateway_link: "https://gateway.example/test" },
  { ...unknownCreation, payment_session_id: "payses_test" },
  { ...unknownCreation, order_id: "order_test" },
  { ...unknownCreation, verified_at: new Date() },
  { ...unknownCreation, gateway_evidence: { operation: "verify", outcome: "unknown" } },
])("preserves an in-flight or financially relevant hold", async (attempt) => {
  const { container, updateCheckoutAdmissions } = mockContainer(attempt)
  await expect(activeCheckoutForMutation(container, "cart_test")).resolves.toBe(attempt)
  expect(updateCheckoutAdmissions).not.toHaveBeenCalled()
})
