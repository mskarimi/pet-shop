import { setTimeout as wait } from "node:timers/promises"
import { jibimoClient, SepGatewayError } from "../jibimo-client"
import {
  createInMemorySepTerminalLimiter,
  SEP_TERMINAL_DEFAULT_MAX_CONCURRENCY,
  sepTerminalMaxConcurrency,
  SepTerminalDeferredError,
  SepVerifyWindowElapsedError,
} from "../terminal-limiter"

const config = {
  apiKey: "fixture-only-key",
  terminal: "123456",
  returnUrl: "https://shop.example/api/commerce/payment/gateways/sep/callback",
}

describe("SEP shared terminal limiter", () => {
  it("defaults to 100 concurrent requests per terminal as a project setting and validates overrides", () => {
    expect(SEP_TERMINAL_DEFAULT_MAX_CONCURRENCY).toBe(100)
    expect(sepTerminalMaxConcurrency({})).toBe(100)
    expect(sepTerminalMaxConcurrency({ SEP_TERMINAL_MAX_CONCURRENCY: "   " })).toBe(100)
    expect(sepTerminalMaxConcurrency({ SEP_TERMINAL_MAX_CONCURRENCY: "25" })).toBe(25)
    expect(() => sepTerminalMaxConcurrency({ SEP_TERMINAL_MAX_CONCURRENCY: "0" })).toThrow("Invalid SEP_TERMINAL_MAX_CONCURRENCY")
    expect(() => sepTerminalMaxConcurrency({ SEP_TERMINAL_MAX_CONCURRENCY: "-5" })).toThrow("Invalid SEP_TERMINAL_MAX_CONCURRENCY")
    expect(() => sepTerminalMaxConcurrency({ SEP_TERMINAL_MAX_CONCURRENCY: "abc" })).toThrow("Invalid SEP_TERMINAL_MAX_CONCURRENCY")
  })

  it("enforces shared concurrency ceiling across Request, Inquiry, and Verify with near-deadline Verify priority", async () => {
    const limiter = createInMemorySepTerminalLimiter({ maxConcurrency: 1, defaultWaitBudgetMs: 2_000, verifyWaitBudgetMs: 2_000 })
    const order: string[] = []
    let active = 0
    let peak = 0
    let releaseFirst!: () => void
    const firstBusy = new Promise<void>((resolve) => { releaseFirst = resolve })
    let firstEntered!: () => void
    const firstStarted = new Promise<void>((resolve) => { firstEntered = resolve })

    const transport = jest.fn(async (url: string, init?: RequestInit) => {
      active++
      peak = Math.max(peak, active)
      try {
        if (url.endsWith("/trx/trx-fallback-1")) {
          order.push("fallback-1")
          firstEntered()
          await firstBusy
          return Response.json({ tracking_id: "trx-fallback-1", amount: 50_000, status: 0, state_code: 0 })
        }
        if (url.endsWith("/v2/ipg/request")) {
          order.push("request")
          return Response.json({ trx: "trx-req", link: "https://api.jibimo.com/v2/ipg/redirect/REQ", amount: 50_000 })
        }
        if (url.endsWith("/trx/trx-cb")) {
          order.push("callback")
          return Response.json({ tracking_id: "trx-cb", amount: 50_000, status: 0, state_code: 99 })
        }
        if (url.endsWith("/v2/ipg/verify")) {
          const body = JSON.parse(String(init?.body)) as { trx: string }
          order.push(`verify-${body.trx}`)
          return Response.json({ tracking_id: body.trx, amount: 50_000, status: 1, state_code: 100 })
        }
        order.push("follow-up")
        return Response.json({ tracking_id: "trx-follow", amount: 50_000, status: 1, state_code: 100 })
      } finally {
        active--
      }
    })

    const client = jibimoClient(config, transport, limiter)
    const now = Date.now()
    const p1 = client.inquire("trx-fallback-1", { priority: "fallback", deadlineAt: new Date(now + 10_000) })
    await firstStarted

    const p2 = client.inquire("trx-follow", { priority: "follow_up", deadlineAt: new Date(now + 1_000) })
    const p3 = client.request(50_000, { priority: "request", deadlineAt: new Date(now + 1_000) })
    const p4 = client.inquire("trx-cb", { priority: "callback", deadlineAt: new Date(now + 5_000) })
    const p5 = client.verify("late", { priority: "verify", deadlineAt: new Date(now + 60_000) })
    const p6 = client.verify("urgent", { priority: "verify", deadlineAt: new Date(now + 5_000) })

    await wait(10)
    releaseFirst()
    await Promise.all([p1, p2, p3, p4, p5, p6])

    expect(peak).toBe(1)
    expect(order).toEqual([
      "fallback-1",
      "verify-urgent",
      "verify-late",
      "callback",
      "request",
      "follow-up",
    ])
  })

  it("suppresses unsent Verify when beforeSend returns false and releases the lease without calling transport", async () => {
    const limiter = createInMemorySepTerminalLimiter({ maxConcurrency: 1 })
    const transport = jest.fn(async () => Response.json({ tracking_id: "trx-1", amount: 50_000, status: 1, state_code: 100 }))
    const client = jibimoClient(config, transport, limiter)

    await expect(
      client.verify("trx-1", {
        priority: "verify",
        deadlineAt: new Date(Date.now() - 100),
        beforeSend: () => false,
      }),
    ).rejects.toBeInstanceOf(SepVerifyWindowElapsedError)
    expect(transport).not.toHaveBeenCalled()

    await expect(client.inquire("trx-1")).resolves.toMatchObject({ trx: "trx-1", state: 100 })
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it("propagates HTTP 429 Retry-After backoff across callers and defers without hitting transport", async () => {
    const limiter = createInMemorySepTerminalLimiter({ maxConcurrency: 2, defaultWaitBudgetMs: 25 })
    const transport = jest.fn(async () => new Response(null, { status: 429, headers: { "Retry-After": "12" } }))
    const client = jibimoClient(config, transport, limiter)

    await expect(client.inquire("trx-1")).rejects.toMatchObject({
      status: 429,
      category: "temporary_outage",
      retryAfterMs: 12_000,
    })
    expect(transport).toHaveBeenCalledTimes(1)

    const deferred = await client.request(50_000).catch((err: unknown) => err)
    expect(deferred).toBeInstanceOf(SepTerminalDeferredError)
    expect(deferred).toMatchObject({
      deferred: true,
      deferReason: "terminal_backoff",
      requestNotSent: true,
      category: "temporary_outage",
    })
    expect((deferred as SepGatewayError).retryAfterMs).toBeGreaterThan(10_000)
    expect(transport).toHaveBeenCalledTimes(1)
  })
})
