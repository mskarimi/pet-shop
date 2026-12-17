import { jibimoClient, normalizeBankTrackingCode, resolveConfirmedBankTrackingCode } from "../jibimo-client"

const config = { apiKey: "fixture-only-key", terminal: "123456", returnUrl: "https://shop.example/payment/gateways/sep/callback" }
const trx = "00012345678901234567890"
const link = "https://api.jibimo.com/v2/ipg/redirect/ABC"
const amount = 50_000

describe("Jibimo IPG transport", () => {
  it("preserves field-level creation errors and redacts the API key", async () => {
    const transport = async () => Response.json({
      errors: { token: "خطا در پرداخت", return_url: [`Invalid value ${config.apiKey}`] },
      unrelated: "ignored",
    }, { status: 422 })

    await expect(jibimoClient(config, transport).request(amount)).rejects.toMatchObject({
      status: 422, outcome: "unknown",
      errors: { token: "خطا در پرداخت", return_url: ["Invalid value [REDACTED]"] },
    })
  })

  it("preserves array error messages and tolerates non-JSON rejection bodies", async () => {
    const json = async () => Response.json({ errors: ["دسترسی رد شد"] }, { status: 403 })
    const html = async () => new Response("<html>Forbidden</html>", { status: 403 })
    await expect(jibimoClient(config, json).request(amount)).rejects.toMatchObject({
      status: 403, outcome: "rejected", errors: ["دسترسی رد شد"],
    })
    await expect(jibimoClient(config, html).request(amount)).rejects.toMatchObject({
      status: 403, outcome: "rejected", errors: undefined,
    })
  })

  it("serializes a fixed terminal, return URL and integer Rial amount", async () => {
    const transport = jest.fn(async (_url: string, _init?: RequestInit) => Response.json({ trx, link, amount }))
    expect(await jibimoClient(config, transport).request(amount)).toEqual({ trx, link })
    const [url, init] = transport.mock.calls[0]
    expect(url).toBe("https://api.jibimo.com/v2/ipg/request")
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "X-API-KEY": config.apiKey } })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(init?.body))).toEqual({
      amount, terminal_code: 123456, return_url: config.returnUrl, redirect_method: "GET", customer_pays_wage: false,
    })
  })

  it("maps verification and inquiry without carrying card or payer fields", async () => {
    const transport = jest.fn(async (_url: string, _init?: RequestInit) => Response.json({
      tracking_id: trx, status: 1, state_code: 100, amount, rrn: "998877665544", card_hash: "ignored", mobile_number: "ignored",
    }))
    const client = jibimoClient(config, transport)
    const evidence = { trx, amount, status: 1, state: 100, terminal: null, bank_tracking_code: null }
    expect(await client.verify(trx)).toEqual(evidence)
    expect(await client.inquire(trx)).toEqual(evidence)
    expect(transport.mock.calls[0]).toEqual(["https://api.jibimo.com/v2/ipg/verify", expect.objectContaining({
      method: "POST", body: JSON.stringify({ trx }),
    })])
    expect(transport.mock.calls[1]).toEqual([`https://api.jibimo.com/v2/ipg/trx/${trx}`, expect.objectContaining({ method: "GET" })])
  })

  it.each([100, 101])(
    "maps trace_number preserving leading zeros on Inquiry and Verify for state %i without using rrn or tracking_id",
    async (stateCode) => {
      const transport = jest.fn(async () => Response.json({
        tracking_id: trx,
        rrn: "987654321012",
        trace_number: "00123456",
        status: 1,
        state_code: stateCode,
        amount,
        terminal_code: "123456",
      }))
      const client = jibimoClient(config, transport)
      const expected = {
        trx,
        amount,
        status: 1,
        state: stateCode,
        terminal: "123456",
        bank_tracking_code: "00123456",
      }
      await expect(client.inquire(trx)).resolves.toEqual(expected)
      await expect(client.verify(trx)).resolves.toEqual(expected)
    },
  )

  it.each([undefined, null, "", "   ", 123456, "bad\nline", "x".repeat(129)])(
    "returns null bank_tracking_code when trace_number is missing or invalid (%p)",
    async (traceNumber) => {
      const transport = jest.fn(async () => Response.json({
        tracking_id: trx,
        rrn: "987654321012",
        ...(traceNumber !== undefined ? { trace_number: traceNumber } : {}),
        status: 1,
        state_code: 100,
        amount,
      }))
      const client = jibimoClient(config, transport)
      await expect(client.inquire(trx)).resolves.toMatchObject({ trx, bank_tracking_code: null })
      await expect(client.verify(trx)).resolves.toMatchObject({ trx, bank_tracking_code: null })
    },
  )

  it("normalizes and preserves previously confirmed bank tracking codes", () => {
    expect(normalizeBankTrackingCode(" 00123456 ")).toBe("00123456")
    expect(normalizeBankTrackingCode("")).toBeNull()
    expect(resolveConfirmedBankTrackingCode("00123456", null)).toBe("00123456")
    expect(resolveConfirmedBankTrackingCode("00123456", undefined)).toBe("00123456")
    expect(resolveConfirmedBankTrackingCode("00123456", "99999999")).toBe("00123456")
    expect(resolveConfirmedBankTrackingCode(null, "00654321")).toBe("00654321")
    expect(resolveConfirmedBankTrackingCode("   ", "00654321")).toBe("00654321")
  })

  it.each([[401, "rejected"], [403, "rejected"], [424, "unknown"], [500, "unknown"]])(
    "classifies request HTTP %i without a second call", async (status, outcome) => {
      const transport = jest.fn(async () => new Response(null, { status }))
      await expect(jibimoClient(config, transport).request(amount)).rejects.toMatchObject({ outcome, status })
      expect(transport).toHaveBeenCalledTimes(1)
    },
  )

  it("uses the post-deadline timeout without changing the initial transport timeout", async () => {
    const timeout = jest.spyOn(AbortSignal, "timeout")
    const transport = jest.fn(async () => Response.json({ tracking_id: trx, status: 1, state_code: 100, amount }))
    try {
      const client = jibimoClient(config, transport)
      await client.inquire(trx)
      await client.inquire(trx, 10_000)
      expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([5_000, 10_000])
    } finally {
      timeout.mockRestore()
    }
  })

  it.each([[401, "authentication"], [403, "authentication"], [424, "temporary_outage"], [503, "temporary_outage"]])(
    "classifies Inquiry HTTP %i by its qualification", async (status, category) => {
      const transport = async () => new Response(null, { status: Number(status) })
      await expect(jibimoClient(config, transport).inquire(trx, 10_000)).rejects.toMatchObject({ category, status })
    },
  )

  it.each([["ECONNRESET", "connection", false], ["ETIMEDOUT", "timeout", false], ["ENOTFOUND", "connection", true], ["UND_ERR_CONNECT_TIMEOUT", "timeout", true]])(
    "distinguishes %s before the HTTP response from failure reading its body", async (code, category, requestNotSent) => {
      const failure = Object.assign(new Error("transport failure"), { cause: { code } })
      const beforeResponse = async () => { throw failure }
      const duringBody = async () => new Response(new ReadableStream({
        start(body) { body.error(failure) },
      }), { status: 200 })

      await expect(jibimoClient(config, beforeResponse).request(amount))
        .rejects.toMatchObject({ category, status: undefined, requestNotSent })
      await expect(jibimoClient(config, duringBody).request(amount))
        .rejects.toMatchObject({ category, status: 200, requestNotSent: false })
    },
  )

  it("keeps a transport failure indeterminate and rejects invalid input before I/O", async () => {
    const transport = jest.fn(async () => { throw new Error("fixture abort") })
    const client = jibimoClient(config, transport)
    await expect(client.request(10_000.5)).rejects.toMatchObject({ outcome: "rejected" })
    await expect(client.request(9_999)).rejects.toMatchObject({ outcome: "rejected" })
    await expect(client.request(1_000_000_001)).rejects.toMatchObject({ outcome: "rejected" })
    expect(transport).not.toHaveBeenCalled()
    await expect(client.request(amount)).rejects.toMatchObject({ outcome: "unknown" })
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it.each([10_000, 10_001, 999_999_999, 1_000_000_000])(
    "accepts boundary Rial amount %i and sends a single gateway request",
    async (boundaryAmount) => {
      const transport = jest.fn(async () => Response.json({ trx, link, amount: boundaryAmount }))
      await expect(jibimoClient(config, transport).request(boundaryAmount)).resolves.toEqual({ trx, link })
      expect(transport).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    { trx: 9007199254740992, link },
    { link },
    { trx: "", link },
    { trx, link: "https://foreign.example/v2/ipg/redirect/ABC" },
    { trx, link, amount: amount + 100 },
  ])("holds invalid creation evidence as indeterminate", async (data) => {
    await expect(jibimoClient(config, async () => Response.json(data)).request(amount))
      .rejects.toMatchObject({ outcome: "unknown", category: "invalid_response" })
  })

  it("extracts bodyless and partial 424 evidence on Inquiry and Verify", async () => {
    const empty424 = async () => new Response(null, { status: 424 })
    await expect(jibimoClient(config, empty424).inquire(trx)).rejects.toMatchObject({
      status: 424,
      category: "temporary_outage",
      partialEvidence: undefined,
    })

    const mismatch424 = async () => Response.json({ tracking_id: "other_trx", amount: amount + 1 }, { status: 424 })
    await expect(jibimoClient(config, mismatch424).verify(trx)).rejects.toMatchObject({
      status: 424,
      category: "temporary_outage",
      partialEvidence: { trx: "other_trx", amount: amount + 1 },
    })

    const malformed424 = async () => new Response("not-json", { status: 424 })
    await expect(jibimoClient(config, malformed424).inquire(trx)).rejects.toMatchObject({
      status: 424,
      partialEvidence: { invalid_supplied_field: true },
    })
  })
})
