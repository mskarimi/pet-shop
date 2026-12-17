import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"
import { checkoutAdmissions } from "../cart/admission"
import { isSepFollowUpTerminalUnpaid, readSepFollowUpState } from "./sep-follow-up-state"
import { orderShipmentDecision, withOrderSettlement } from "./shipment-permission"

type Attempt = Awaited<ReturnType<ReturnType<typeof checkoutAdmissions>["retrieveCheckoutAdmission"]>>
type Evidence = Record<string, unknown>

const identifier = z.string().min(1).max(128)
export const sepAttemptQuery = z.object({
  q: identifier.optional(),
  order_id: identifier.optional(),
  cursor: identifier.optional(),
  created_from: z.iso.datetime({ offset: true }).optional(),
  created_to: z.iso.datetime({ offset: true }).optional(),
  outcome: z.enum(["pending", "order_confirmed", "wallet_credited", "review", "failed", "unpaid"]).optional(),
  discrepancy: z.enum(["mismatch", "clear"]).optional(),
}).strict()

const HISTORY_LIMIT = 50
const OPERATOR_EVIDENCE_KEYS = [
  "terminal_annotation",
  "inquiry_retries",
  "manual_shipment_approval",
  "settlement_checks",
  "attempt_settlement_checks",
  "creation_references",
] as const

function outcome(attempt: Attempt) {
  if (isSepFollowUpTerminalUnpaid(readSepFollowUpState(attempt.follow_up_control))) return "unpaid"
  if (attempt.status === "applied" && attempt.order_id) return "order_confirmed"
  if (attempt.wallet_credit_transaction_id) return "wallet_credited"
  if (attempt.status === "review" || attempt.local_recovery_held) return "review"
  if (attempt.status === "released") return "failed"
  return "pending"
}

function hasNoIssuedPaymentArtifacts(attempt: Attempt) {
  return !attempt.gateway_transaction_id &&
    !attempt.gateway_link &&
    !attempt.payment_session_id &&
    !attempt.verified_at &&
    !attempt.payment_id &&
    !attempt.order_id &&
    !attempt.callback_received_at &&
    !attempt.wallet_credit_transaction_id
}

function failureStage(attempt: Attempt): "link_issuance" | null {
  if (attempt.status !== "released" && attempt.status !== "review") return null
  if (!hasNoIssuedPaymentArtifacts(attempt)) return null
  const evidence = attempt.gateway_evidence
  if (!evidence || evidence.operation !== "request") return null
  if (evidence.trx != null || evidence.state === 0) return null
  if (evidence.outcome === "rejected" || evidence.outcome === "unknown") return "link_issuance"
  return null
}

function creationFailure(attempt: Attempt) {
  if (failureStage(attempt) !== "link_issuance") return null
  const evidence = attempt.gateway_evidence
  if (!evidence) return null
  return {
    requested_at: typeof evidence.requested_at === "string" ? evidence.requested_at : null,
    observed_at: typeof evidence.observed_at === "string" ? evidence.observed_at : null,
    http_status: typeof evidence.http_status === "number" ? evidence.http_status : null,
    outcome: typeof evidence.outcome === "string" ? evidence.outcome : null,
    failure_category: typeof evidence.failure_category === "string" ? evidence.failure_category : null,
    request_not_sent: typeof evidence.request_not_sent === "boolean" ? evidence.request_not_sent : null,
  }
}

function parseTimestamp(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof value === "string" && value.length > 0) {
    const ms = Date.parse(value)
    return Number.isNaN(ms) ? null : ms
  }
  return null
}

function lastActivityAt(
  attempt: Attempt,
  latestCall?: { requested_at: Date; completed_at: Date | null } | null,
): string | null {
  const candidates = [
    attempt.gateway_request_started_at,
    attempt.callback_received_at,
    attempt.verified_at,
    attempt.follow_up_passed_at,
    attempt.manual_shipment_approved_at,
    attempt.gateway_disputed_at,
    attempt.gateway_evidence?.requested_at,
    attempt.gateway_evidence?.observed_at,
    latestCall?.requested_at,
    latestCall?.completed_at,
  ]
  let latest: number | null = null
  for (const candidate of candidates) {
    const ms = parseTimestamp(candidate)
    if (ms !== null && (latest === null || ms > latest)) latest = ms
  }
  return latest === null ? null : new Date(latest).toISOString()
}

function sanitizedOperatorEvidence(value: Attempt["operator_evidence"]) {
  if (!value || typeof value !== "object") return null
  const picked: Record<string, unknown> = {}
  for (const key of OPERATOR_EVIDENCE_KEYS) {
    if (key in value && value[key] !== undefined) picked[key] = value[key]
  }
  return Object.keys(picked).length > 0 ? picked : null
}

async function orderNumbers(container: MedusaContainer, orderIds: string[]) {
  if (!orderIds.length) return new Map<string, string | null>()
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order", fields: ["id", "display_id"], filters: { id: orderIds },
  })
  return new Map(data.map((order) => [order.id, order.display_id == null ? null : String(order.display_id)]))
}

function identifierValues(attempt: Attempt, displayId?: string | null) {
  return {
    store_tracking_code: attempt.store_tracking_code ?? attempt.id,
    bank_tracking_code: attempt.bank_tracking_code,
    trx: attempt.gateway_transaction_id,
    attempt_id: attempt.id,
    order_id: attempt.order_id,
    order_display_id: displayId ?? null,
    payment_id: attempt.payment_id,
    cart_id: attempt.cart_id,
    wallet_reference: attempt.wallet_credit_transaction_id ? attempt.id : null,
    wallet_transaction_id: attempt.wallet_credit_transaction_id,
  }
}

export async function listSepAttempts(container: MedusaContainer, input: z.infer<typeof sepAttemptQuery>) {
  const admissions = checkoutAdmissions(container)
  const orderIds = input.q && /^[1-9]\d{0,8}$/.test(input.q)
    ? (await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "order", fields: ["id"], filters: { display_id: input.q },
    })).data.map((order) => order.id)
    : []
  const pageSize = 25
  const createdAt = {
    ...(input.created_from && { $gte: new Date(input.created_from) }),
    ...(input.created_to && { $lte: new Date(input.created_to) }),
  }
  const filters = {
    method: "sep" as const,
    ...(input.order_id && { order_id: input.order_id }),
    ...(input.q && {
      $or: [
        { id: input.q }, { store_tracking_code: input.q }, { bank_tracking_code: input.q },
        { gateway_transaction_id: input.q }, { order_id: input.q }, { payment_id: input.q },
        { cart_id: input.q }, { wallet_credit_transaction_id: input.q },
        ...(orderIds.length ? [{ order_id: orderIds }] : []),
      ],
    }),
    ...(Object.keys(createdAt).length > 0 && { created_at: createdAt }),
  }
  const selected: Attempt[] = []
  let after = input.cursor
  while (selected.length <= pageSize) {
    const rows = await admissions.listCheckoutAdmissions({
      ...filters,
      ...(after && { id: { $gt: after } }),
    }, { take: pageSize + 1, order: { id: "ASC" } })
    for (const attempt of rows) {
      if (input.outcome && outcome(attempt) !== input.outcome) continue
      if (input.discrepancy && Boolean(attempt.gateway_disputed_at) !== (input.discrepancy === "mismatch")) continue
      selected.push(attempt)
      if (selected.length > pageSize) break
    }
    if (rows.length <= pageSize) break
    after = rows[rows.length - 1].id
  }
  const page = selected.slice(0, pageSize)
  const displays = await orderNumbers(container, page.flatMap((attempt) => attempt.order_id ? [attempt.order_id] : []))
  return {
    attempts: page.map((attempt) => {
      const values = identifierValues(attempt, attempt.order_id ? displays.get(attempt.order_id) : undefined)
      const expected = expectedValues(attempt)
      return {
        ...values,
        amount: expected.amount,
        currency_code: expected.currency,
        created_at: attempt.created_at.toISOString(),
        last_activity_at: lastActivityAt(attempt),
        outcome: outcome(attempt),
        failure_stage: failureStage(attempt),
        discrepancy: Boolean(attempt.gateway_disputed_at),
        matched_identifiers: Object.entries(values).filter(([, value]) => value === input.q).map(([field]) => field),
      }
    }),
    next_cursor: selected.length > pageSize ? page[page.length - 1].id : null,
  }
}

function expectedValues(attempt: Attempt) {
  return {
    trx: attempt.gateway_transaction_id,
    amount: attempt.amount == null ? null : MathBN.convert(attempt.amount).toNumber(),
    terminal: attempt.gateway_expected_terminal,
    currency: attempt.currency_code,
    bank_tracking_code: attempt.bank_tracking_code,
  }
}

function observation(value: Evidence | null, expected: ReturnType<typeof expectedValues>) {
  if (!value) return null
  const evidence = {
    operation: typeof value.operation === "string" ? value.operation : null,
    requested_at: typeof value.requested_at === "string" ? value.requested_at : null,
    observed_at: typeof value.observed_at === "string" ? value.observed_at : null,
    http_status: typeof value.http_status === "number" ? value.http_status : null,
    status: typeof value.status === "number" ? value.status : null,
    state: typeof value.state === "number" ? value.state : null,
    trx: typeof value.trx === "string" ? value.trx : null,
    terminal: typeof value.terminal === "string" ? value.terminal : null,
    amount: typeof value.amount === "number" ? value.amount : null,
    bank_tracking_code: typeof value.bank_tracking_code === "string" ? value.bank_tracking_code : null,
    outcome: typeof value.outcome === "string" ? value.outcome : null,
    classification: typeof value.classification === "string" ? value.classification : null,
  }
  const mismatches = (["trx", "amount", "terminal", "bank_tracking_code"] as const).flatMap((field) => {
    const actual = evidence[field]
    const wanted = expected[field]
    return actual !== null && wanted !== null && actual !== wanted
      ? [{ field, expected: wanted, observed: actual }]
      : []
  })
  const comparison = mismatches.some((item) => item.field !== "bank_tracking_code") ? "mismatch"
    : evidence.http_status === 200 && evidence.trx === expected.trx && evidence.trx !== null &&
      evidence.amount === expected.amount && evidence.amount !== null ? "match" : "insufficient_evidence"
  return { ...evidence, comparison, mismatches }
}

export async function sepConfirmationObservation(container: MedusaContainer, attempt: Attempt) {
  if (attempt.confirmation_call_id) {
    const [call] = await checkoutAdmissions(container).listSepGatewayCalls({
      id: attempt.confirmation_call_id, attempt_id: attempt.id,
    }, { take: 1 })
    return call?.completed_at && call.observation
      ? { call_id: call.id, source: "recorded", value: call.observation }
      : null
  }
  const expected = expectedValues(attempt)
  const history: unknown[] = Array.isArray(attempt.gateway_evidence?.history)
    ? attempt.gateway_evidence.history : [attempt.gateway_evidence]
  const value = history.find((entry): entry is Evidence => {
    if (!entry || typeof entry !== "object" || !attempt.verified_at) return false
    const candidate = observation(entry as Evidence, expected)
    return Boolean(candidate && ["verify", "inquire"].includes(candidate.operation ?? "") &&
      candidate.status === 1 && [100, 101].includes(candidate.state ?? 0) &&
      candidate.comparison === "match" && candidate.terminal === attempt.gateway_terminal_code &&
      candidate.observed_at && Date.parse(candidate.observed_at) <= attempt.verified_at.getTime())
  })
  return value ? { call_id: null, source: "legacy", value } : null
}

export async function readSepAttempt(container: MedusaContainer, id: string) {
  const service = checkoutAdmissions(container)
  const [attempt] = await service.listCheckoutAdmissions({ id, method: "sep" }, { take: 1 })
  if (!attempt) throw new MedusaError(MedusaError.Types.NOT_FOUND, "SEP attempt not found.")
  const expected = expectedValues(attempt)
  const [confirmation, [calls, historyTotal], displays, decision] = await Promise.all([
    sepConfirmationObservation(container, attempt),
    service.listAndCountSepGatewayCalls({ attempt_id: id }, { take: HISTORY_LIMIT, order: { requested_at: "DESC", id: "DESC" } }),
    orderNumbers(container, attempt.order_id ? [attempt.order_id] : []),
    attempt.order_id ? withOrderSettlement(container, attempt.order_id, async () => {
      const shipment = await orderShipmentDecision(container, attempt.order_id!)
      return shipment.attempt?.id === id ? {
        eligible: shipment.reason === null, reason: shipment.reason, basis: shipment.basis,
        decision_call_id: typeof shipment.attempt.follow_up_control?.matching_call_id === "string"
          ? shipment.attempt.follow_up_control.matching_call_id : null,
      } : null
    }) : null,
  ])
  const latestInquiry = calls.find((call) => call.operation === "inquire")
  const [lastInquiry] = latestInquiry ? [latestInquiry] : await service.listSepGatewayCalls({
    attempt_id: id, operation: "inquire",
  }, { take: 1, order: { requested_at: "DESC", id: "DESC" } })
  const [decisionCall] = decision?.decision_call_id
    ? await service.listSepGatewayCalls({ id: decision.decision_call_id, attempt_id: id }, { take: 1 })
    : []
  const history = calls.map((call) => ({
    call_id: call.id, operation: call.operation, requested_at: call.requested_at.toISOString(),
    completed_at: call.completed_at?.toISOString() ?? null, evidence: observation(call.observation, expected),
  }))
  return {
    ...identifierValues(attempt, attempt.order_id ? displays.get(attempt.order_id) : undefined),
    expected,
    created_at: attempt.created_at.toISOString(),
    last_activity_at: lastActivityAt(attempt, calls[0]),
    outcome: outcome(attempt),
    failure_stage: failureStage(attempt),
    creation_failure: creationFailure(attempt),
    confirmation: confirmation ? { ...confirmation, value: observation(confirmation.value, expected) } : null,
    latest_inquiry: lastInquiry
      ? { call_id: lastInquiry.id, value: observation(lastInquiry.observation, expected) } : null,
    shipment: decision,
    shipment_inquiry: decisionCall
      ? { call_id: decisionCall.id, value: observation(decisionCall.observation, expected) } : null,
    operator_evidence: sanitizedOperatorEvidence(attempt.operator_evidence),
    history,
    history_total: historyTotal,
    history_limit: HISTORY_LIMIT,
  }
}

export type SepAttemptList = Awaited<ReturnType<typeof listSepAttempts>>
export type SepAttemptDetail = Awaited<ReturnType<typeof readSepAttempt>>
