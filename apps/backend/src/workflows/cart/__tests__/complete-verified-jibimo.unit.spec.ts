/// <reference types="jest" />

const mockCompleteCartRun = jest.fn()
const mockCapturePaymentRun = jest.fn()

jest.mock("@medusajs/medusa/core-flows", () => ({
  completeCartWorkflow: jest.fn(() => ({ run: mockCompleteCartRun })),
  capturePaymentWorkflow: jest.fn(() => ({ run: mockCapturePaymentRun })),
}))

import { createMedusaContainer, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow, capturePaymentWorkflow } from "@medusajs/medusa/core-flows"
import { CHECKOUT_ADMISSION_MODULE } from "../../../modules/checkout-admission"
import type { GatewayVerificationResult } from "../../../modules/payment-jibimo/completion/types"
import { completeVerifiedJibimoPaymentWorkflow } from "../complete-verified-jibimo"

function baseVerification(overrides: Partial<GatewayVerificationResult> = {}): GatewayVerificationResult {
  return {
    success: true,
    gateway: "jibimo",
    mode: "mock",
    transactionId: "mock_jibimo_trx_123",
    providerReference: "mock_ref_123",
    reference: "ref_123",
    amount: 150_000,
    currencyCode: "irr",
    cartId: "cart_1",
    customerId: "cus_1",
    paymentCollectionId: "paycol_1",
    paymentSessionId: "payses_1",
    ...overrides,
  }
}

function baseCart(overrides: Record<string, unknown> = {}) {
  return {
    id: "cart_1",
    completed_at: null,
    total: 150_000,
    currency_code: "irr",
    email: "buyer@example.test",
    items: [{ id: "item_1" }],
    customer: { id: "cus_1" },
    shipping_address: { id: "addr_1" },
    shipping_methods: [{ id: "ship_1" }],
    payment_collection: {
      id: "paycol_1",
      amount: 150_000,
      currency_code: "irr",
      payment_sessions: [
        {
          id: "payses_1",
          amount: 150_000,
          currency_code: "irr",
          provider_id: "pp_jibimo_jibimo",
          status: "requires_more",
          data: { trx: "mock_jibimo_trx_123" },
        },
      ],
    },
    ...overrides,
  }
}

function createContainer(options: {
  activeAdmission?: Record<string, unknown>
  cart?: Record<string, unknown> | null
  orderCartRows?: Record<string, unknown>[]
  payments?: Record<string, unknown>[]
  trace?: string[]
} = {}) {
  const trace = options.trace ?? []
  const execute = jest.fn(async (key: string, fn: () => Promise<unknown>) => {
    trace.push(`lock:enter:${key}`)
    try {
      return await fn()
    } finally {
      trace.push(`lock:exit:${key}`)
    }
  })
  const activeForCart = jest.fn(async () => {
    trace.push("admission:activeForCart")
    return options.activeAdmission
  })
  const graph = jest.fn(async ({ entity }: { entity: string }) => {
    if (entity === "cart") {
      return { data: options.cart === null ? [] : [options.cart ?? baseCart()] }
    }
    if (entity === "order_cart") {
      return { data: options.orderCartRows ?? [{ order_id: "order_1" }] }
    }
    return { data: [] }
  })
  const updatePaymentSession = jest.fn(async () => {
    trace.push("payment:updatePaymentSession")
    return undefined
  })
  const listPayments = jest.fn().mockResolvedValue(
    options.payments ?? [
      {
        id: "pay_1",
        amount: 150_000,
        captured_at: null,
        payment_session: { id: "payses_1" },
        captures: [],
      },
    ],
  )

  const container = createMedusaContainer()
  container.register(Modules.LOCKING, { resolve: () => ({ execute }) })
  container.register(CHECKOUT_ADMISSION_MODULE, { resolve: () => ({ activeForCart }) })
  container.register("query", { resolve: () => ({ graph }) })
  container.register(Modules.PAYMENT, { resolve: () => ({ updatePaymentSession, listPayments }) })

  return {
    container,
    execute,
    activeForCart,
    graph,
    updatePaymentSession,
    listPayments,
    trace,
  }
}

describe("completeVerifiedJibimoPaymentWorkflow", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockCompleteCartRun.mockResolvedValue({ errors: [], result: { id: "order_1" } })
    mockCapturePaymentRun.mockResolvedValue({ result: { id: "pay_1", captured_at: new Date().toISOString() } })
  })

  it("rejects failed verification, unsupported gateway, or invalid Rial amounts inside cart lock", async () => {
    const ctx = createContainer()

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
        input: baseVerification({ success: false, failureReason: "canceled" }),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining("canceled") })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
        input: baseVerification({ gateway: "sep" as never }),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining("Unsupported payment gateway") })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
        input: baseVerification({ amount: 0 }),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining("Payment amount must be a positive integer") })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
        input: baseVerification({ amount: 150_000.5 }),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining("Payment amount must be a positive integer") })

    expect(ctx.execute).toHaveBeenNthCalledWith(1, "checkout-admission:cart_1", expect.any(Function), { timeout: 15 })
    expect(mockCompleteCartRun).not.toHaveBeenCalled()
  })

  it("rejects with paymentInProgress when an active checkout admission exists for the cart", async () => {
    const ctx = createContainer({ activeAdmission: { id: "ckad_active", active: true } })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({ input: baseVerification() }),
    ).rejects.toMatchObject({ message: expect.stringContaining("پرداخت این سبد خرید در حال بررسی است") })

    expect(ctx.activeForCart).toHaveBeenCalledWith("cart_1")
    expect(ctx.updatePaymentSession).not.toHaveBeenCalled()
  })

  it.each([
    ["missing cart", null, "Cart was not found"],
    ["empty cart items", baseCart({ items: [] }), "Cart has no items"],
    ["missing shipping address", baseCart({ shipping_address: null }), "Cart is missing a shipping address"],
    ["missing shipping methods", baseCart({ shipping_methods: [] }), "Cart is missing a shipping method"],
    ["customer mismatch", baseCart({ customer: { id: "cus_other" } }), "Payment customer mismatch"],
    ["missing payment collection", baseCart({ payment_collection: null }), "Cart is missing a payment collection"],
    [
      "payment collection mismatch",
      baseCart({
        payment_collection: { id: "paycol_other", amount: 150_000, currency_code: "irr", payment_sessions: [] },
      }),
      "Payment collection mismatch",
    ],
    [
      "collection currency mismatch",
      baseCart({
        payment_collection: { id: "paycol_1", amount: 150_000, currency_code: "usd", payment_sessions: [] },
      }),
      "Payment currency mismatch",
    ],
    [
      "collection amount mismatch",
      baseCart({
        payment_collection: { id: "paycol_1", amount: 120_000, currency_code: "irr", payment_sessions: [] },
      }),
      "Payment amount mismatch",
    ],
    [
      "wrong provider session",
      baseCart({
        payment_collection: {
          id: "paycol_1",
          amount: 150_000,
          currency_code: "irr",
          payment_sessions: [{ id: "payses_1", provider_id: "pp_sep_sep", currency_code: "irr", amount: 150_000 }],
        },
      }),
      "Active payment session did not match the verified Jibimo transaction",
    ],
    [
      "multiple payment sessions",
      baseCart({
        payment_collection: {
          id: "paycol_1",
          amount: 150_000,
          currency_code: "irr",
          payment_sessions: [
            { id: "payses_1", provider_id: "pp_jibimo_jibimo", currency_code: "irr", amount: 150_000 },
            { id: "payses_2", provider_id: "pp_jibimo_jibimo", currency_code: "irr", amount: 150_000 },
          ],
        },
      }),
      "Active payment session did not match the verified Jibimo transaction",
    ],
  ])("validates preconditions (%s)", async (_label, cart, expectedMessage) => {
    const ctx = createContainer({ cart })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({ input: baseVerification() }),
    ).rejects.toMatchObject({ message: expect.stringContaining(expectedMessage) })

    expect(ctx.updatePaymentSession).not.toHaveBeenCalled()
    expect(mockCompleteCartRun).not.toHaveBeenCalled()
  })

  it("holds cart admission lock across session marking, cart completion, and single capture", async () => {
    const trace: string[] = []
    const ctx = createContainer({ trace })
    mockCompleteCartRun.mockImplementation(async () => {
      trace.push("workflow:completeCart")
      return { errors: [], result: { id: "order_1" } }
    })
    mockCapturePaymentRun.mockImplementation(async () => {
      trace.push("workflow:capturePayment")
      return { result: { id: "pay_1", captured_at: new Date().toISOString() } }
    })

    const { result } = await completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
      input: baseVerification(),
    })

    expect(result).toEqual({
      orderId: "order_1",
      order: { id: "order_1" },
      alreadyCompleted: false,
    })
    expect(trace).toEqual([
      "lock:enter:checkout-admission:cart_1",
      "admission:activeForCart",
      "payment:updatePaymentSession",
      "workflow:completeCart",
      "workflow:capturePayment",
      "lock:exit:checkout-admission:cart_1",
    ])
    expect(ctx.updatePaymentSession).toHaveBeenCalledWith({
      id: "payses_1",
      currency_code: "irr",
      amount: 150_000,
      data: expect.objectContaining({
        trx: "mock_jibimo_trx_123",
        verify_status: "success",
        reference_id: "mock_ref_123",
        tracking_id: "mock_jibimo_trx_123",
        provider_reference: "mock_ref_123",
        transaction_status: "verified",
        capture_handled_by: "medusa_payment_lifecycle",
      }),
    })
    expect(completeCartWorkflow).toHaveBeenCalledTimes(1)
    expect(mockCompleteCartRun).toHaveBeenCalledWith({
      input: { id: "cart_1" },
      throwOnError: false,
    })
    expect(capturePaymentWorkflow).toHaveBeenCalledTimes(1)
    expect(mockCapturePaymentRun).toHaveBeenCalledWith({
      input: { payment_id: "pay_1", amount: 150_000 },
    })
  })

  it("returns the same order on consecutive workflow retries without duplicate orders or captures", async () => {
    let completedAt: string | null = null
    let capturedAt: string | null = null
    let captures: Array<{ id: string; amount: number }> = []

    const trace: string[] = []
    const ctx = createContainer({ trace })
    ctx.graph.mockImplementation(async ({ entity }: { entity: string }) => {
      if (entity === "cart") return { data: [baseCart({ completed_at: completedAt })] }
      if (entity === "order_cart") return { data: [{ order_id: "order_1" }] }
      return { data: [] }
    })
    ctx.listPayments.mockImplementation(async () => [
      {
        id: "pay_1",
        amount: 150_000,
        captured_at: capturedAt,
        payment_session: { id: "payses_1" },
        captures,
      },
    ])
    mockCompleteCartRun.mockImplementation(async () => {
      completedAt = "2026-12-12T10:00:00.000Z"
      return { errors: [], result: { id: "order_1" } }
    })
    mockCapturePaymentRun.mockImplementation(async () => {
      capturedAt = "2026-12-12T10:00:01.000Z"
      captures = [{ id: "cap_1", amount: 150_000 }]
      return { result: { id: "pay_1", captured_at: capturedAt } }
    })

    const first = await completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
      input: baseVerification(),
    })
    const second = await completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
      input: baseVerification(),
    })

    expect(first.result).toEqual({
      orderId: "order_1",
      order: { id: "order_1" },
      alreadyCompleted: false,
    })
    expect(second.result).toEqual({
      orderId: "order_1",
      order: null,
      alreadyCompleted: true,
    })
    expect(mockCompleteCartRun).toHaveBeenCalledTimes(1)
    expect(mockCapturePaymentRun).toHaveBeenCalledTimes(1)
  })

  it("recovers missing capture exactly once when cart is already completed but payment is uncaptured", async () => {
    let capturedAt: string | null = null
    let captures: Array<{ id: string; amount: number }> = []

    const ctx = createContainer({
      cart: baseCart({ completed_at: "2026-12-12T10:00:00.000Z" }),
    })
    ctx.listPayments.mockImplementation(async () => [
      {
        id: "pay_1",
        amount: 150_000,
        captured_at: capturedAt,
        payment_session: { id: "payses_1" },
        captures,
      },
    ])
    mockCapturePaymentRun.mockImplementation(async () => {
      capturedAt = "2026-12-12T10:00:01.000Z"
      captures = [{ id: "cap_1", amount: 150_000 }]
      return { result: { id: "pay_1", captured_at: capturedAt } }
    })

    const first = await completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
      input: baseVerification(),
    })
    const second = await completeVerifiedJibimoPaymentWorkflow(ctx.container).run({
      input: baseVerification(),
    })

    expect(first.result).toEqual({
      orderId: "order_1",
      order: null,
      alreadyCompleted: true,
    })
    expect(second.result).toEqual({
      orderId: "order_1",
      order: null,
      alreadyCompleted: true,
    })
    expect(mockCompleteCartRun).not.toHaveBeenCalled()
    expect(mockCapturePaymentRun).toHaveBeenCalledTimes(1)
    expect(mockCapturePaymentRun).toHaveBeenCalledWith({
      input: { payment_id: "pay_1", amount: 150_000 },
    })
  })

  it("propagates completeCartWorkflow error messages without calling capture", async () => {
    const ctx = createContainer()
    mockCompleteCartRun.mockResolvedValue({
      errors: [{ error: { message: "Inventory reservation failed" } }],
      result: null,
    })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({ input: baseVerification() }),
    ).rejects.toMatchObject({ message: expect.stringContaining("Inventory reservation failed") })

    expect(mockCapturePaymentRun).not.toHaveBeenCalled()
  })

  it("throws when no payment matches the verified payment session", async () => {
    const ctx = createContainer({
      payments: [
        {
          id: "pay_other",
          amount: 150_000,
          captured_at: null,
          payment_session: { id: "payses_other" },
          captures: [],
        },
      ],
    })

    await expect(
      completeVerifiedJibimoPaymentWorkflow(ctx.container).run({ input: baseVerification() }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("Payment was not found for the verified Jibimo transaction"),
    })

    expect(mockCapturePaymentRun).not.toHaveBeenCalled()
  })
})
