import { createOpenApiDocument } from "../../../api/openapi"

type JsonSchema = Record<string, unknown>

function matchesSchema(
  value: unknown,
  schema: JsonSchema,
  components: Record<string, JsonSchema>,
): boolean {
  if ("$ref" in schema && typeof schema.$ref === "string") {
    const name = schema.$ref.replace("#/components/schemas/", "")
    return matchesSchema(value, components[name] ?? {}, components)
  }
  if ("not" in schema && schema.not && typeof schema.not === "object") {
    if (matchesSchema(value, schema.not as JsonSchema, components)) return false
  }
  if ("allOf" in schema && Array.isArray(schema.allOf)) {
    return schema.allOf.every((branch) => matchesSchema(value, branch as JsonSchema, components))
  }
  if ("oneOf" in schema && Array.isArray(schema.oneOf)) {
    const count = schema.oneOf.filter((branch) => matchesSchema(value, branch as JsonSchema, components)).length
    return count === 1
  }
  if (schema.nullable === true && value === null) return true
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false
  if (schema.type === "string") return typeof value === "string"
  if (schema.type === "boolean") return typeof value === "boolean"
  if (schema.type === "number") return typeof value === "number" && Number.isFinite(value)
  if (schema.type === "integer") {
    if (typeof value !== "number" || !Number.isInteger(value)) return false
    if (typeof schema.minimum === "number" && value < schema.minimum) return false
    return true
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return false
    const itemSchema = schema.items as JsonSchema | undefined
    return itemSchema ? value.every((item) => matchesSchema(item, itemSchema, components)) : true
  }
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false
    const record = value as Record<string, unknown>
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (typeof req === "string" && !(req in record)) return false
      }
    }
    const props = (schema.properties ?? {}) as Record<string, JsonSchema>
    for (const [key, propSchema] of Object.entries(props)) {
      if (key in record && !matchesSchema(record[key], propSchema, components)) return false
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(record)) {
        if (!(key in props)) return false
      }
    }
    return true
  }
  return true
}

describe("SEP OpenAPI 409 oneOf & 502 contract", () => {
  const doc = createOpenApiDocument() as unknown as {
    paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: JsonSchema }> }> }>>
    components: { schemas: Record<string, JsonSchema> }
  }
  const components = doc.components.schemas

  it("matches every checkout 409 payload against exactly one oneOf branch", () => {
    const schema409 = doc.paths["/store/carts/{cart_id}/sep-payment"].post.responses["409"].content!["application/json"].schema
    const branches = schema409.oneOf as JsonSchema[]
    expect(branches).toHaveLength(3)

    const blockedWithWait = {
      code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
      attempt_id: "ckad_123",
      retry_wait_seconds: 42,
      message: "پرداخت قبلی تا ۴۲ ثانیه دیگر بررسی می‌شود.",
    }
    const blockedNullWait = {
      code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
      attempt_id: "ckad_123",
      retry_wait_seconds: null,
      message: "نتیجه پرداخت قبلی هنوز مشخص نیست. لطفاً کمی بعد دوباره تلاش کنید.",
    }
    const quoteConflict = {
      type: "conflict",
      code: "cart_price_changed",
      message: "قیمت یا مبلغ نهایی سبد خرید تغییر کرده است.",
      cart: { id: "cart_123" },
      quote_revision: "cqv1_abc",
      previous_total: 100000,
      current_total: 120000,
      currency_code: "irr",
    }
    const genericConflict = {
      type: "conflict",
      message: "پرداخت این سبد خرید در حال بررسی است.",
    }

    for (const payload of [blockedWithWait, blockedNullWait, quoteConflict, genericConflict]) {
      const matched = branches.filter((branch) => matchesSchema(payload, branch, components))
      expect(matched).toHaveLength(1)
    }

    // Explicit regression assertion: blocked response with message is excluded from the generic ErrorResponse branch.
    expect(matchesSchema(blockedWithWait, branches[2], components)).toBe(false)
    expect(matchesSchema(blockedNullWait, branches[2], components)).toBe(false)
    expect(matchesSchema(quoteConflict, branches[2], components)).toBe(false)
  })

  it("matches every wallet top-up 409 payload against exactly one oneOf branch", () => {
    const schema409 = doc.paths["/store/wallet/top-up/initiate"].post.responses["409"].content!["application/json"].schema
    const branches = schema409.oneOf as JsonSchema[]
    expect(branches).toHaveLength(2)

    const blockedWithMessage = {
      code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
      attempt_id: "wtu_123",
      retry_wait_seconds: 15,
      message: "پرداخت قبلی تا ۱۵ ثانیه دیگر بررسی می‌شود.",
    }
    const idempotencyConflict = {
      type: "conflict",
      message: "کلید یکتای درخواست قبلاً با روش یا مبلغ متفاوت ثبت شده است.",
    }

    expect(branches.filter((branch) => matchesSchema(blockedWithMessage, branch, components))).toHaveLength(1)
    expect(branches.filter((branch) => matchesSchema(idempotencyConflict, branch, components))).toHaveLength(1)
    expect(matchesSchema(blockedWithMessage, branches[1], components)).toBe(false)
  })

  it("documents 502 SEP_PAYMENT_ISSUANCE_FAILED on both checkout and wallet initiation", () => {
    const checkout502 = doc.paths["/store/carts/{cart_id}/sep-payment"].post.responses["502"].content!["application/json"].schema
    const wallet502 = doc.paths["/store/wallet/top-up/initiate"].post.responses["502"].content!["application/json"].schema

    expect(matchesSchema({
      code: "SEP_PAYMENT_ISSUANCE_FAILED",
      message: "امکان انتقال به درگاه پرداخت بانکی وجود نداشت. لطفاً دوباره تلاش کنید.",
    }, checkout502, components)).toBe(true)

    expect(matchesSchema({
      code: "SEP_PAYMENT_ISSUANCE_FAILED",
      message: "امکان انتقال به درگاه پرداخت بانکی وجود نداشت. لطفاً دوباره تلاش کنید.",
      top_up: {
        id: "wtu_1",
        customer_id: "cus_1",
        amount: 50000,
        currency_code: "irr",
        gateway: "sep",
        status: "failed",
        payment_reference: "ref_1",
        gateway_transaction_id: null,
        bank_tracking_code: null,
        store_credit_account_id: null,
        store_credit_transaction_id: null,
        failure_reason: "gateway_issuance_failed",
        processed_at: null,
      },
    }, wallet502, components)).toBe(true)
  })

  it("documents RBAC permission fields on wallet top-up original-resolution GET without altering checkout", () => {
    const walletGetSchema = doc.paths["/admin/wallet-top-ups/{id}/original-resolution"].get.responses["200"].content!["application/json"].schema
    const checkoutGetSchema = doc.paths["/admin/sep-attempts/{id}/original-resolution"].get.responses["200"].content!["application/json"].schema

    expect(matchesSchema({
      can_resolve: false,
      has_resolution_permission: false,
      has_approve_permission: false,
      access_message: "Wallet top-up original resolution permission is required.",
      legacy: false,
      is_open_review: false,
      can_recheck: false,
      can_approve: false,
      can_mark_unpaid: false,
      eligible_evidence_call_id: null,
      latest_evidence: null,
    }, walletGetSchema, components)).toBe(true)

    expect(matchesSchema({
      can_resolve: true,
      has_resolution_permission: true,
      has_approve_permission: false,
      access_message: null,
      legacy: false,
      is_open_review: true,
      can_recheck: true,
      can_approve: false,
      can_mark_unpaid: true,
      eligible_evidence_call_id: "call_1",
      latest_evidence: {
        call_id: "call_1",
        operation: "inquire",
        completed_at: "2026-12-16T12:00:00.000Z",
        outcome: "response",
        state: 0,
        source: "operator",
      },
    }, walletGetSchema, components)).toBe(true)

    expect((checkoutGetSchema.required as string[])).not.toContain("has_resolution_permission")
    expect(matchesSchema({
      can_resolve: true,
      legacy: false,
      is_open_review: true,
      can_recheck: true,
      can_approve: true,
      can_mark_unpaid: false,
      eligible_evidence_call_id: null,
      latest_evidence: null,
      ownership_review_required: false,
      can_recover_ownership: false,
    }, checkoutGetSchema, components)).toBe(true)
  })

  it("documents Medusa RBAC authorization on wallet adjustment endpoints without retired WALLET_ADJUSTMENT_OPERATOR_IDS", () => {
    const listOp = doc.paths["/admin/wallet-top-ups"].get as unknown as {
      description: string
      responses: Record<string, { content?: Record<string, { schema: JsonSchema }> }>
    }
    const listSchema = listOp.responses["200"].content!["application/json"].schema
    const openOp = doc.paths["/admin/wallet-top-ups/{id}/discrepancy-reviews"].post as unknown as {
      description: string
    }
    const resolveOp = doc.paths["/admin/wallet-top-ups/{id}/discrepancy-reviews/{review_id}/resolve"].post as unknown as {
      description: string
    }

    expect(listOp.description).toContain("wallet_top_up_adjustment:review_and_adjust")
    expect(openOp.description).toContain("wallet_top_up_adjustment:review_and_adjust")
    expect(resolveOp.description).toContain("wallet_top_up_adjustment:review_and_adjust")
    expect(JSON.stringify(doc)).not.toContain("WALLET_ADJUSTMENT_OPERATOR_IDS")

    expect(matchesSchema({
      top_ups: [],
      count: 0,
      limit: 25,
      offset: 0,
      can_adjust: true,
      adjustment_access_message: null,
    }, listSchema, components)).toBe(true)

    expect(matchesSchema({
      top_ups: [],
      count: 0,
      limit: 25,
      offset: 0,
      can_adjust: false,
      adjustment_access_message: "Wallet discrepancy adjustment permission (wallet_top_up_adjustment:review_and_adjust) is required to open or resolve wallet discrepancy reviews.",
    }, listSchema, components)).toBe(true)
  })

  it("aligns Store GET /store/wallet/top-ups pagination, parameters, and responses without single-attempt 403/404 while preserving detail endpoint", () => {
    const listOp = doc.paths["/store/wallet/top-ups"].get as unknown as {
      description: string
      parameters?: Array<{
        name: string
        in: string
        required?: boolean
        schema?: { type?: string; minimum?: number; maximum?: number; default?: number }
      }>
      responses: Record<string, { description?: string; content?: Record<string, { schema: JsonSchema }> }>
    }
    const detailOp = doc.paths["/store/wallet/top-up/{id}"].get as unknown as {
      responses: Record<string, { description?: string; content?: Record<string, { schema: JsonSchema }> }>
    }

    expect(Object.keys(listOp.responses).sort()).toEqual(["200", "400", "401", "default"])
    expect(listOp.responses["403"]).toBeUndefined()
    expect(listOp.responses["404"]).toBeUndefined()
    expect(listOp.description).toContain("limit=20")
    expect(listOp.description).toContain("offset=0")
    expect(listOp.description).toContain("created_at DESC, id DESC")
    expect(listOp.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "limit",
          in: "query",
          required: false,
          schema: expect.objectContaining({ type: "integer", minimum: 1, maximum: 100, default: 20 }),
        }),
        expect.objectContaining({
          name: "offset",
          in: "query",
          required: false,
          schema: expect.objectContaining({ type: "integer", minimum: 0, default: 0 }),
        }),
      ]),
    )

    expect(Object.keys(detailOp.responses).sort()).toEqual(["200", "401", "403", "404", "default"])

    const listSchema = listOp.responses["200"].content!["application/json"].schema
    expect(matchesSchema({ top_ups: [], count: 0, limit: 20, offset: 0 }, listSchema, components)).toBe(true)
    expect(matchesSchema({ top_ups: [] }, listSchema, components)).toBe(false)
    const safeAttempt = {
      id: "wtu_01",
      customer_id: "cus_01",
      amount: 150000,
      currency_code: "irr",
      gateway: "sep",
      status: "cancelled",
      payment_reference: "wtu_ref_1",
      gateway_transaction_id: "sepfx_1",
      bank_tracking_code: null,
      store_credit_account_id: null,
      store_credit_transaction_id: null,
      failure_reason: "payment_cancelled",
      processed_at: "2026-12-16T12:00:00.000Z",
      created_at: "2026-12-16T11:59:00.000Z",
      updated_at: "2026-12-16T12:00:00.000Z",
    }
    expect(matchesSchema({ top_ups: [safeAttempt], count: 1, limit: 20, offset: 0 }, listSchema, components)).toBe(true)
    expect(
      matchesSchema({ top_ups: [{ ...safeAttempt, gateway_link: "https://example.test" }], count: 1, limit: 20, offset: 0 }, listSchema, components),
    ).toBe(false)
    expect(
      matchesSchema({ top_ups: [{ ...safeAttempt, gateway_evidence: {} }], count: 1, limit: 20, offset: 0 }, listSchema, components),
    ).toBe(false)
    expect(
      matchesSchema(
        {
          top_ups: [{ ...safeAttempt, original_resolution: {} }],
          count: 1,
          limit: 20,
          offset: 0,
        },
        listSchema,
        components,
      ),
    ).toBe(false)
  })

  it("documents unpaid payment results and two-check SEP shipment readiness fields", () => {
    const paymentResultSchema = components.PaymentResultResponse
    expect(
      matchesSchema(
        {
          success: false,
          status: "unpaid",
          message: "تأیید نهایی پرداخت انجام نشد و سفارش به‌عنوان پرداخت‌نشده لغو گردید.",
          tracking_id: "SEP-TRK-1",
          bank_tracking_id: null,
          payment_review_required: false,
        },
        paymentResultSchema,
        components,
      ),
    ).toBe(true)

    const shipmentGetSchema = doc.paths["/admin/orders/{id}/sep-shipment"].get.responses["200"].content!["application/json"].schema
    expect(
      matchesSchema(
        {
          sep: true,
          eligible: false,
          reason: "follow_up_not_due",
          hold_message: "Waiting for the first post-verification SEP inquiry (30 minutes after verification).",
          schedule: "two_check_30_60",
          payment_outcome: "paid",
          basis: null,
          follow_up_due_at: "2026-12-17T12:30:00.000Z",
          next_check_at: "2026-12-17T12:30:00.000Z",
          follow_up_cycle: 1,
          follow_up_checkpoints: [
            {
              cycle: 1,
              index: 1,
              id: "c1_p1",
              due_at: "2026-12-17T12:30:00.000Z",
              dispatched_at: null,
              completed_at: null,
              outcome: null,
              result: null,
              call_id: null,
            },
            {
              cycle: 1,
              index: 2,
              id: "c1_p2",
              due_at: "2026-12-17T13:00:00.000Z",
              dispatched_at: null,
              completed_at: null,
              outcome: null,
              result: null,
              call_id: null,
            },
          ],
          latest_inquiry: null,
          attempt_id: "ckad_123",
          operator_evidence: null,
          manual_shipment_approval: null,
          financial_review: null,
          approval_payment: null,
          actions: { annotate_terminal: false, retry_inquiry: false, approve_shipment: false },
        },
        shipmentGetSchema,
        components,
      ),
    ).toBe(true)

    const attemptsListSchema = doc.paths["/admin/sep-attempts"].get.responses["200"].content!["application/json"].schema
    expect(
      matchesSchema(
        {
          attempts: [
            {
              store_tracking_code: "SEP-1",
              bank_tracking_code: null,
              trx: "trx_1",
              attempt_id: "ckad_1",
              order_id: "order_1",
              order_display_id: "101",
              payment_id: "pay_1",
              cart_id: "cart_1",
              wallet_reference: null,
              wallet_transaction_id: null,
              created_at: "2026-12-17T12:00:00.000Z",
              last_activity_at: "2026-12-17T13:00:00.000Z",
              outcome: "unpaid",
              failure_stage: null,
              amount: 50000,
              currency_code: "irr",
              discrepancy: false,
              matched_identifiers: [],
            },
          ],
          next_cursor: null,
        },
        attemptsListSchema,
        components,
      ),
    ).toBe(true)
  })
})
