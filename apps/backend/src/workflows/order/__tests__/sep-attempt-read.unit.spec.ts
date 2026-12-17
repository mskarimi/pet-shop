import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CHECKOUT_ADMISSION_MODULE } from "../../../modules/checkout-admission"
import { listSepAttempts, readSepAttempt, sepAttemptQuery } from "../sep-attempt-read"

function baseAttempt(overrides: Record<string, unknown> = {}) {
  return {
    id: "ckad_01",
    cart_id: "cart_01",
    customer_id: "cus_01",
    method: "sep" as const,
    active: false,
    status: "released" as const,
    amount: 500_000,
    currency_code: "irr",
    wallet_account_id: null,
    payment_collection_id: null,
    payment_session_id: null,
    purchase_snapshot: null,
    store_tracking_code: "0012345678",
    bank_tracking_code: null,
    gateway_transaction_id: null,
    gateway_request_started_at: null,
    gateway_expected_terminal: "123456",
    gateway_evidence: null,
    operator_evidence: null,
    confirmation_call_id: null,
    local_retry_count: 0,
    local_recovery_held: false,
    unpaid_poll_observed: false,
    gateway_retry_count: 0,
    gateway_link: null,
    callback_received_at: null,
    next_check_at: null,
    follow_up_due_at: null,
    follow_up_passed_at: null,
    follow_up_control: null,
    manual_shipment_approved_at: null,
    gateway_disputed_at: null,
    gateway_terminal_code: null,
    wallet_credit_transaction_id: null,
    verified_amount: null,
    verified_at: null,
    order_id: null,
    payment_id: null,
    created_at: new Date("2026-12-01T10:00:00.000Z"),
    ...overrides,
  }
}

function mockContainer(options: {
  attempts?: Record<string, unknown>[]
  calls?: Record<string, unknown>[]
  callsTotal?: number
  orders?: Array<{ id: string; display_id: number | null }>
}) {
  const listCheckoutAdmissions = jest.fn().mockResolvedValue(options.attempts ?? [])
  const listSepGatewayCalls = jest.fn().mockResolvedValue(options.calls ?? [])
  const listAndCountSepGatewayCalls = jest.fn().mockResolvedValue([
    options.calls ?? [],
    options.callsTotal ?? (options.calls?.length ?? 0),
  ])
  const graph = jest.fn().mockResolvedValue({ data: options.orders ?? [] })
  const container = {
    resolve: (key: string) => {
      if (key === CHECKOUT_ADMISSION_MODULE) {
        return { listCheckoutAdmissions, listSepGatewayCalls, listAndCountSepGatewayCalls }
      }
      if (key === ContainerRegistrationKeys.QUERY) return { graph }
      throw new Error(`Unexpected resolve: ${key}`)
    },
  } as unknown as MedusaContainer
  return { container, listCheckoutAdmissions, listSepGatewayCalls, listAndCountSepGatewayCalls, graph }
}

describe("sepAttemptQuery validation", () => {
  it("accepts exact order_id combined with existing filters and rejects unknown keys", () => {
    const parsed = sepAttemptQuery.safeParse({
      q: "001234",
      order_id: "order_01",
      outcome: "failed",
      discrepancy: "clear",
      created_from: "2026-12-01T00:00:00.000Z",
      created_to: "2026-12-02T23:59:59.999Z",
      cursor: "ckad_01",
    })
    expect(parsed.success).toBe(true)
    expect(sepAttemptQuery.safeParse({ outcome: "unpaid" }).success).toBe(true)
    expect(sepAttemptQuery.safeParse({ order_id: "" }).success).toBe(false)
    expect(sepAttemptQuery.safeParse({ unexpected: "1" }).success).toBe(false)
  })
})

describe("listSepAttempts", () => {
  it("distinguishes persisted link-issuance failure from generic released and payment failure", async () => {
    const issuedAt = "2026-12-01T10:01:00.000Z"
    const issuanceFailure = baseAttempt({
      id: "ckad_01",
      status: "released",
      gateway_evidence: {
        operation: "request", requested_at: issuedAt, observed_at: issuedAt,
        outcome: "rejected", http_status: 401, failure_category: "authentication", request_not_sent: false,
      },
    })
    const genericReleased = baseAttempt({
      id: "ckad_02",
      status: "released",
      gateway_evidence: null,
    })
    const paymentFailed = baseAttempt({
      id: "ckad_03",
      status: "released",
      gateway_transaction_id: "00998877",
      gateway_link: "https://api.jibimo.com/v2/ipg/redirect/secret",
      gateway_evidence: {
        operation: "inquire", requested_at: issuedAt, observed_at: issuedAt,
        state: -3, trx: "00998877", original_request_closed: true, no_outstanding_payment: true,
      },
    })
    const terminalUnpaid = baseAttempt({
      id: "ckad_04",
      status: "applied",
      order_id: "order_unpaid",
      gateway_transaction_id: "00998866",
      follow_up_control: {
        schedule: "two_check_30_60",
        cycle: 1,
        cycle_started_at: issuedAt,
        checkpoints: [
          { index: 1, id: "c1_p1", due_at: issuedAt, call_id: "c1", dispatched_at: issuedAt, completed_at: issuedAt, outcome: "success", result: "matching" },
          { index: 2, id: "c1_p2", due_at: issuedAt, call_id: "c2", dispatched_at: issuedAt, completed_at: issuedAt, outcome: "failed", result: "timeout" },
        ],
        history: [],
        outcome: "terminal_unpaid",
        terminal_unpaid: {
          decided_at: issuedAt,
          cycle: 1,
          sequence: "success_then_failed",
          first_call_id: "c1",
          second_call_id: "c2",
          order_canceled_at: issuedAt,
          status_updated_at: issuedAt,
        },
        closed: true,
        uncertain: false,
      },
    })
    const { container, listCheckoutAdmissions } = mockContainer({
      attempts: [issuanceFailure, genericReleased, paymentFailed, terminalUnpaid],
    })

    const result = await listSepAttempts(container, { order_id: "order_filter" })
    expect(listCheckoutAdmissions).toHaveBeenCalledWith(
      expect.objectContaining({ method: "sep", order_id: "order_filter" }),
      { take: 26, order: { id: "ASC" } },
    )
    expect(result.attempts).toEqual([
      expect.objectContaining({
        attempt_id: "ckad_01", amount: 500_000, currency_code: "irr",
        outcome: "failed", failure_stage: "link_issuance", last_activity_at: issuedAt,
      }),
      expect.objectContaining({
        attempt_id: "ckad_02", amount: 500_000, currency_code: "irr",
        outcome: "failed", failure_stage: null, last_activity_at: null,
      }),
      expect.objectContaining({
        attempt_id: "ckad_03", amount: 500_000, currency_code: "irr",
        outcome: "failed", failure_stage: null, trx: "00998877", last_activity_at: issuedAt,
      }),
      expect.objectContaining({
        attempt_id: "ckad_04", amount: 500_000, currency_code: "irr",
        outcome: "unpaid", failure_stage: null, order_id: "order_unpaid",
      }),
    ])
  })
})

describe("readSepAttempt", () => {
  it("returns sanitized creation failure, bounded history scope, allowlisted operator evidence, and no gateway_link", async () => {
    const issuedAt = "2026-12-01T10:02:00.000Z"
    const attempt = baseAttempt({
      id: "ckad_01",
      status: "released",
      gateway_evidence: {
        operation: "request", requested_at: issuedAt, observed_at: issuedAt,
        outcome: "unknown", http_status: 503, failure_category: "temporary_outage", request_not_sent: false,
        secret_field: "should-not-leak",
      },
      operator_evidence: {
        creation_references: [{ actor_id: "user_1", reason: "ticket", evidence_reference: "REF-1" }],
        internal_secret: "should-not-leak",
      },
    })
    const { container } = mockContainer({ attempts: [attempt], calls: [], callsTotal: 0 })
    const detail = await readSepAttempt(container, "ckad_01")
    const serialized = JSON.stringify(detail)

    expect(serialized).not.toContain("should-not-leak")
    expect(detail).toMatchObject({
      attempt_id: "ckad_01",
      store_tracking_code: "0012345678",
      outcome: "failed",
      failure_stage: "link_issuance",
      last_activity_at: issuedAt,
      creation_failure: {
        requested_at: issuedAt, observed_at: issuedAt, http_status: 503,
        outcome: "unknown", failure_category: "temporary_outage", request_not_sent: false,
      },
      confirmation: null,
      latest_inquiry: null,
      history: [],
      history_total: 0,
      history_limit: 50,
      operator_evidence: {
        creation_references: [{ actor_id: "user_1", reason: "ticket", evidence_reference: "REF-1" }],
      },
    })
  })
})
