import {
  buildPaymentResultRedirectUrl,
  buildWalletTopUpResultRedirectUrl,
  resolveStorefrontPaymentResultUrl,
} from "../completion/redirects"

const originalEnvironment = { ...process.env }

afterEach(() => {
  process.env = { ...originalEnvironment }
})

describe("storefront payment result redirects", () => {
  it("derives order and wallet result URLs from STOREFRONT_PUBLIC_ORIGIN over legacy settings", () => {
    process.env.NODE_ENV = "production"
    process.env.STOREFRONT_PUBLIC_ORIGIN = "https://pawsland.ir"
    process.env.STOREFRONT_PAYMENT_RESULT_URL = "https://legacy.example.test/checkout/payment-result"
    process.env.PUBLIC_STOREFRONT_URL = "https://other.example.test"

    expect(buildPaymentResultRedirectUrl("payres_123")).toBe(
      "https://pawsland.ir/payment-result?result_id=payres_123",
    )
    expect(
      buildWalletTopUpResultRedirectUrl({
        status: "success",
        topUpId: "wtu_123",
        reference: "ref_123",
      }),
    ).toBe(
      "https://pawsland.ir/payment-result?type=wallet_top_up&status=success&top_up_id=wtu_123&reference=ref_123",
    )
  })

  it("allows loopback HTTP in development and test while rejecting invalid STOREFRONT_PUBLIC_ORIGIN without fallback", () => {
    process.env.STOREFRONT_PAYMENT_RESULT_URL = "https://legacy.example.test/payment-result"

    for (const env of ["development", "test"] as const) {
      process.env.NODE_ENV = env
      process.env.STOREFRONT_PUBLIC_ORIGIN = "http://localhost:8000"
      expect(resolveStorefrontPaymentResultUrl().toString()).toBe("http://localhost:8000/payment-result")

      process.env.STOREFRONT_PUBLIC_ORIGIN = "http://127.0.0.1:8000"
      expect(resolveStorefrontPaymentResultUrl().toString()).toBe("http://127.0.0.1:8000/payment-result")
    }

    process.env.NODE_ENV = "production"
    process.env.STOREFRONT_PUBLIC_ORIGIN = "http://localhost:8000"
    expect(() => resolveStorefrontPaymentResultUrl()).toThrow("Invalid STOREFRONT_PUBLIC_ORIGIN")

    process.env.NODE_ENV = "development"
    for (const invalid of [
      "http://example.invalid",
      "https://pawsland.ir/payment-result",
      "https://pawsland.ir?foo=bar",
      "https://user:pass@pawsland.ir",
      "javascript:alert(1)",
    ]) {
      process.env.STOREFRONT_PUBLIC_ORIGIN = invalid
      expect(() => resolveStorefrontPaymentResultUrl()).toThrow("Invalid STOREFRONT_PUBLIC_ORIGIN")
    }
  })

  it("preserves legacy compatibility fallbacks in precedence order when STOREFRONT_PUBLIC_ORIGIN is unset", () => {
    delete process.env.STOREFRONT_PUBLIC_ORIGIN

    process.env.STOREFRONT_PAYMENT_RESULT_URL = "https://legacy.example.test/checkout/payment-result"
    process.env.PUBLIC_STOREFRONT_URL = "https://public.example.test"
    expect(buildPaymentResultRedirectUrl("payres_1")).toBe(
      "https://legacy.example.test/checkout/payment-result?result_id=payres_1",
    )
    expect(
      buildWalletTopUpResultRedirectUrl({ status: "failed", topUpId: "wtu_1" }),
    ).toBe("https://legacy.example.test/payment-result?type=wallet_top_up&status=failed&top_up_id=wtu_1")

    delete process.env.STOREFRONT_PAYMENT_RESULT_URL
    expect(buildPaymentResultRedirectUrl("payres_2")).toBe(
      "https://public.example.test/payment-result?result_id=payres_2",
    )

    delete process.env.PUBLIC_STOREFRONT_URL
    process.env.STORE_FRONTEND_URL = "https://store-front.example.test"
    expect(buildPaymentResultRedirectUrl("payres_3")).toBe(
      "https://store-front.example.test/payment-result?result_id=payres_3",
    )

    delete process.env.STORE_FRONTEND_URL
    process.env.FRONTEND_URL = "https://frontend.example.test"
    expect(buildPaymentResultRedirectUrl("payres_4")).toBe(
      "https://frontend.example.test/payment-result?result_id=payres_4",
    )

    delete process.env.FRONTEND_URL
    process.env.STORE_CORS = "https://cors-1.example.test,https://cors-2.example.test"
    expect(buildPaymentResultRedirectUrl("payres_5")).toBe(
      "https://cors-1.example.test/payment-result?result_id=payres_5",
    )

    delete process.env.STORE_CORS
    expect(buildPaymentResultRedirectUrl("payres_6")).toBe(
      "http://localhost:8000/payment-result?result_id=payres_6",
    )
  })
})
