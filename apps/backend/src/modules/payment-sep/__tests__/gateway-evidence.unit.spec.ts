/// <reference types="jest" />

import { recordSepGatewayEvidence } from "../gateway-evidence"

describe("recordSepGatewayEvidence", () => {
  it("initializes evidence with a single-entry history when previous is null", () => {
    const first = { operation: "request", outcome: "response", trx: "trx_1" }

    expect(recordSepGatewayEvidence(null, first)).toEqual({
      operation: "request",
      outcome: "response",
      trx: "trx_1",
      history: [first],
    })
  })

  it("promotes the latest observation to top-level fields while preserving prior history", () => {
    const first = { operation: "request", trx: "trx_1", state: 0 }
    const second = { operation: "inquire", trx: "trx_1", state: 99 }
    const third = { operation: "verify", trx: "trx_1", state: 100 }

    const afterSecond = recordSepGatewayEvidence({ ...first, history: [first] }, second)
    const afterThird = recordSepGatewayEvidence(afterSecond, third)

    expect(afterThird).toEqual({
      operation: "verify",
      trx: "trx_1",
      state: 100,
      history: [first, second, third],
    })
  })

  it("bounds history to the most recent 100 observations", () => {
    let evidence: Record<string, unknown> | null = null
    for (let i = 1; i <= 105; i += 1) {
      evidence = recordSepGatewayEvidence(evidence, { seq: i, operation: "inquire" })
    }

    expect(evidence).toMatchObject({ seq: 105, operation: "inquire" })
    const history = (evidence as { history: Array<{ seq: number }> }).history
    expect(history).toHaveLength(100)
    expect(history[0].seq).toBe(6)
    expect(history[99].seq).toBe(105)
  })
})
