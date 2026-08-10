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

  it("posts a Lookup request with configured template, normalized receptor, and OTP token", async () => {
    const fetchMock = jest.fn().mockResolvedValue(response(200, { return: { status: 200, message: "OK" }, entries: {} }))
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
    expect(options.body).toBe("receptor=%2B989123456789&token=482731&template=pawslandotp")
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

  it("rejects malformed provider responses", async () => {
    const client = new KavenegarClient({
      apiKey,
      timeoutMs: 5000,
      fetch: jest.fn().mockResolvedValue(response(200, { return: { status: "200" } })) as unknown as typeof fetch,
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
