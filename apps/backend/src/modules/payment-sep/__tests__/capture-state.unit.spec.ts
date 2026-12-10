import { classifySepCapture, SEP_PROVIDER_ID } from "../capture-state"

const expected = { collectionId: "paycol_exact", sessionId: "payses_exact", amount: 50_000 }
const payment = {
  id: "pay_exact",
  payment_session_id: expected.sessionId,
  payment_collection_id: expected.collectionId,
  provider_id: SEP_PROVIDER_ID,
  currency_code: "irr",
  amount: expected.amount,
  canceled_at: undefined,
  captured_at: undefined,
  captures: [],
}
const capture = { payment_id: payment.id, amount: expected.amount }

describe("SEP capture classification", () => {
  it("permits one capture only when no capture exists", () => {
    expect(classifySepCapture([payment], expected).state).toBe("uncaptured")
  })

  it("accepts the one full capture of the exact payment", () => {
    expect(classifySepCapture([{ ...payment, captures: [capture] }], expected).state).toBe("captured")
  })

  it.each([
    ["partial", [paymentWithCaptures({ ...capture, amount: 20_000 })]],
    ["excess", [paymentWithCaptures({ ...capture, amount: 60_000 })]],
    ["unrelated", [paymentWithCaptures({ ...capture, payment_id: "pay_other" })]],
    ["multiple", [paymentWithCaptures({ ...capture, amount: 20_000 }, { ...capture, amount: 30_000 })]],
    ["wrong session", [{ ...payment, payment_session_id: "payses_other", captures: [capture] }]],
    ["multiple payments", [payment, { ...payment, id: "pay_other" }]],
    ["missing history", [{ ...payment, captures: undefined }]],
    ["timestamp alone", [{ ...payment, captured_at: new Date() }]],
  ])("holds %s for review", (_scenario, payments) => {
    expect(classifySepCapture(payments, expected).state).toBe("review")
  })
})

function paymentWithCaptures(...captures: (typeof capture)[]) {
  return { ...payment, captures }
}
