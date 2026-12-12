import JibimoPaymentProvider from "../provider"

describe("JibimoPaymentProvider", () => {
  it("initiates, authorizes, updates, captures, refunds, and cancels in mock mode without redirectMethod", async () => {
    const provider = new JibimoPaymentProvider({}, {
      mode: "mock",
      mockEnabled: true,
      backendPublicUrl: "http://localhost:9000",
    })

    const initiated = await provider.initiatePayment({
      amount: 150_000,
      currency_code: "irr",
      data: {
        cart_id: "cart_1",
        session_id: "payses_1",
        reference: "ref_1",
      },
      context: {
        customer: {
          id: "cus_1",
          email: "customer@example.test",
        },
      },
    })

    expect(initiated.status).toBe("requires_more")
    expect(initiated.id).toMatch(/^mock_jibimo_trx_/)
    expect(initiated.data?.payment_url).toBe(`http://localhost:9000/payment/gateways/jibimo/mock?trx=${initiated.id}`)
    expect(initiated.data?.return_url).toBe("http://localhost:9000/payment/gateways/jibimo/callback")

    const authorized = await provider.authorizePayment({ data: initiated.data })
    expect(authorized.status).toBe("authorized")

    const updated = await provider.updatePayment({
      amount: 200_000,
      currency_code: "irr",
      data: initiated.data,
    })
    expect(updated.data?.amount).toBe(200_000)

    const captured = await provider.capturePayment({ data: initiated.data })
    expect(captured.data?.capture_status).toBe("captured")
    expect(captured.data?.captured_amount).toBe(150_000)

    await expect(provider.refundPayment({ amount: 150_000, data: captured.data })).resolves.toEqual({ data: captured.data })
    const canceled = await provider.cancelPayment({ data: initiated.data })
    expect(canceled.data?.canceled_at).toEqual(expect.any(String))
  })

  it("blocks payment operations in disabled mode while preserving session cleanup", async () => {
    const provider = new JibimoPaymentProvider({}, {
      mode: "disabled",
      mockEnabled: false,
      backendPublicUrl: "http://localhost:9000",
    })

    await expect(provider.initiatePayment({ amount: 100_000, currency_code: "irr", data: {} })).rejects.toThrow("Jibimo payments are disabled")
    await expect(provider.authorizePayment({ data: {} })).rejects.toThrow("Jibimo payments are disabled")
    await expect(provider.updatePayment({ amount: 100_000, currency_code: "irr", data: {} })).rejects.toThrow("Jibimo payments are disabled")
    await expect(provider.capturePayment({ data: {} })).rejects.toThrow("Jibimo payments are disabled")
    await expect(provider.refundPayment({ amount: 100_000, data: {} })).rejects.toThrow("Jibimo payments are disabled")
    await expect(provider.cancelPayment({ data: {} })).rejects.toThrow("Jibimo payments are disabled")

    await expect(provider.retrievePayment({ data: { trx: "old" } })).resolves.toEqual({ data: { trx: "old" } })
    await expect(provider.deletePayment({ data: { trx: "old" } })).resolves.toEqual({ data: { trx: "old" } })
  })
})
