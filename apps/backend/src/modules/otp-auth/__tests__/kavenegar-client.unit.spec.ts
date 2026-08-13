/// <reference types="jest" />

import { KavenegarClient } from "../providers/kavenegar-client"
import { KavenegarOtpDeliveryProvider } from "../providers/sms-provider"

const response = (status: number, payload: unknown): Response => ({
  ok: status >= 200 && status < 300,
  status,
  json: jest.fn().mockResolvedValue(payload),
}) as unknown as Response

describe("Kavenegar OTP REST client", () => {
  const apiKey = "test-api-key"

  it("posts a Lookup request with configured template, domestic Kavenegar receptor, and OTP token", async () => {
    const fetchMock = jest.fn().mockResolvedValue(response(200, { return: { status: 200, message: "OK" }, entries: [{ messageid: 1 }] }))
    const provider = new KavenegarOtpDeliveryProvider({
      apiKey,
      template: "pawslandotp",
      timeoutMs: 5000,
      fetch: fetchMock as unknown as typeof fetch,
    })

    await provider.sendOtp("+989123456789", "482731")

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.kavenegar.com/v1/test-api-key/verify/lookup.json")
    expect(options).toEqual(expect.objectContaining({ method: "POST" }))
    expect(options.body).toBe("receptor=09123456789&token=482731&template=pawslandotp")
  })

  it("maps non-success HTTP responses without surfacing the request URL or API key", async () => {
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(500, {})) as unknown as typeof fetch,
    })

    await expect(client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "service", providerStatus: 500, message: "OTP delivery provider failed" })
  })

  it("maps provider 4xx responses to stable internal categories without parsing their bodies", async () => {
    const authenticationClient = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(401, { return: { message: "secret provider body" } })) as unknown as typeof fetch,
    })
    const templateClient = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(422, { return: { message: "secret provider body" } })) as unknown as typeof fetch,
    })

    await expect(authenticationClient.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "authentication", providerStatus: 401, message: "OTP delivery provider failed" })
    await expect(templateClient.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "template", providerStatus: 422, message: "OTP delivery provider failed" })
  })

  it("never exposes an API key from network exceptions or serialized domain errors", async () => {
    const recognizableApiKey = "kavenegar-secret-must-not-leak"
    const client = new KavenegarClient({
      apiKey: recognizableApiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockRejectedValue(new Error(`request failed https://api.kavenegar.com/v1/${recognizableApiKey}/verify/lookup.json token=482731`)) as unknown as typeof fetch,
    })

    try {
      await client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" })
      throw new Error("expected delivery failure")
    } catch (error) {
      expect((error as Error).message).not.toContain(recognizableApiKey)
      expect(JSON.stringify(error)).not.toContain(recognizableApiKey)
      expect((error as Error).message).not.toContain("482731")
      expect(JSON.stringify(error)).not.toContain("482731")
    }
  })

  it("rejects malformed provider responses", async () => {
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(200, { return: { status: "200" } })) as unknown as typeof fetch,
    })

    await expect(client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "malformed_response" })
  })

  it("rejects invalid JSON and a non-success provider status inside HTTP 200", async () => {
    const invalidJsonClient = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue({ ok: true, status: 200, json: jest.fn().mockRejectedValue(new SyntaxError("invalid JSON")) } as unknown as Response) as unknown as typeof fetch,
    })
    const providerStatusClient = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(200, { return: { status: 424 }, entries: [{ messageid: 1 }] })) as unknown as typeof fetch,
    })

    await expect(invalidJsonClient.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "malformed_response", providerStatus: 200 })
    await expect(providerStatusClient.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "service", providerStatus: 424 })
  })

  it("rejects a 200 response without a delivery entry", async () => {
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(200, { return: { status: 200 }, entries: [] })) as unknown as typeof fetch,
    })

    await expect(client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "malformed_response" })
  })

  it("rejects a 200 response with an undocumented non-array entries shape", async () => {
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(200, { return: { status: 200 }, entries: {} })) as unknown as typeof fetch,
    })

    await expect(client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "malformed_response" })
  })

  it("maps network failures to a safe provider error", async () => {
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockRejectedValue(new Error("network unavailable")) as unknown as typeof fetch,
    })

    await expect(client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "network", message: "OTP delivery provider failed" })
  })

  it("maps an aborted request to a timeout without retrying", async () => {
    const fetchMock = jest.fn((_: string, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))
    }))
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 1,
      fetch: fetchMock as unknown as typeof fetch,
    })

    await expect(client.verifyLookup({ receptor: "+989123456789", token: "482731", template: "pawslandotp" }))
      .rejects.toMatchObject({ kind: "timeout", message: "OTP delivery provider failed" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
