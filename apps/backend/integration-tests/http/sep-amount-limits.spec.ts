import { randomUUID } from "node:crypto"
import { ContainerRegistrationKeys, generateJwtToken, MathBN, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"

import { CHECKOUT_ADMISSION_MODULE } from "../../src/modules/checkout-admission"
import type CheckoutAdmissionService from "../../src/modules/checkout-admission/service"
import { SEP_AMOUNT_OUT_OF_RANGE_CODE, SEP_MAX_AMOUNT_RIAL, SEP_MIN_AMOUNT_RIAL } from "../../src/modules/payment-sep/amount-policy"
import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { WALLET_TOP_UP_MODULE } from "../../src/modules/wallet-top-up"
import type WalletTopUpService from "../../src/modules/wallet-top-up/service"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(120_000)

describe("SEP amount limits across checkout, provider discovery, wallet top-up, and full wallet checkout", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let regionId: string
  let salesChannelId: string
  let publishableKey: string
  let freeShippingOptionId: string
  let paidShippingOptionId: string

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `SEP Limits ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: regionId }, update: { payment_providers: [SEP_PROVIDER_ID] } },
    })

    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `SEP Limits ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `SEP Limits ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `SEP Limits loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })

    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `SEP Limits profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `SEP Limits set ${suffix}`,
      type: "shipping",
    })
    const link = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
    })
    const { result: [zone] } = await createServiceZonesWorkflow(container).run({
      input: {
        data: [{
          name: `SEP Limits zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [freeOption, paidOption] } = await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: "Free shipping",
          price_type: "flat",
          service_zone_id: zone.id,
          shipping_profile_id: profile.id,
          provider_id: "manual_manual",
          type: { label: "Free", description: "Free", code: `free-${suffix}` },
          prices: [{ region_id: regionId, amount: 0 }],
          rules: [],
        },
        {
          name: "Paid shipping",
          price_type: "flat",
          service_zone_id: zone.id,
          shipping_profile_id: profile.id,
          provider_id: "manual_manual",
          type: { label: "Paid", description: "Paid", code: `paid-${suffix}` },
          prices: [{ region_id: regionId, amount: 5_000 }],
          rules: [],
        },
      ],
    })
    freeShippingOptionId = freeOption.id
    paidShippingOptionId = paidOption.id
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  function storeFetch(path: string, init: RequestInit = {}, token?: string) {
    return fetch(`${app.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": publishableKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {}),
      },
    })
  }

  async function createCustomer(walletBalance = 0) {
    const suffix = randomUUID()
    const email = `sep-limits-${suffix}@example.test`
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `sep-limits-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
    const storeCredit = app.container.resolve<IStoreCreditModuleService>("store_credit")
    const wallet = await storeCredit.createStoreCreditAccounts({ customer_id: customer.id, currency_code: "irr" })
    if (walletBalance > 0) {
      await storeCredit.creditAccounts([{
        account_id: wallet.id,
        reference: "test_fixture",
        reference_id: suffix,
        amount: walletBalance,
      }])
    }
    return { id: customer.id, email, token, wallet, storeCredit }
  }

  async function createProductWithVariant(amount: number, label = "Item") {
    const suffix = randomUUID()
    const { result: [product] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Product ${label} ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `sku-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount, currency_code: "irr" }],
          }],
        }],
      },
    })
    return product.variants[0].id
  }

  async function createReadyCart(
    customer: Awaited<ReturnType<typeof createCustomer>>,
    variantId: string,
    shippingOptionId = freeShippingOptionId,
    promoCode?: string,
  ) {
    const cartResp = await storeFetch("/store/carts", {
      method: "POST",
      body: JSON.stringify({
        region_id: regionId,
        sales_channel_id: salesChannelId,
        email: customer.email,
        shipping_address: {
          first_name: "Test",
          last_name: "Buyer",
          address_1: "1 Tehran Street",
          city: "Tehran",
          country_code: "ir",
          postal_code: "1234567890",
          phone: "09120000000",
        },
        billing_address: {
          first_name: "Test",
          last_name: "Buyer",
          address_1: "1 Tehran Street",
          city: "Tehran",
          country_code: "ir",
          postal_code: "1234567890",
          phone: "09120000000",
        },
      }),
    }, customer.token)
    expect(cartResp.status).toBe(200)
    const cart = (await cartResp.json()).cart

    const itemResp = await storeFetch(`/store/carts/${cart.id}/line-items`, {
      method: "POST",
      body: JSON.stringify({ variant_id: variantId, quantity: 1 }),
    }, customer.token)
    expect(itemResp.status).toBe(200)

    if (promoCode) {
      const promoResp = await storeFetch(`/store/carts/${cart.id}/promotions`, {
        method: "POST",
        body: JSON.stringify({ promo_codes: [promoCode] }),
      }, customer.token)
      expect(promoResp.status).toBe(200)
    }

    const shipResp = await storeFetch(`/store/carts/${cart.id}/shipping-methods`, {
      method: "POST",
      body: JSON.stringify({ option_id: shippingOptionId }),
    }, customer.token)
    expect(shipResp.status).toBe(200)
    return (await shipResp.json()).cart
  }

  async function refreshQuote(cartId: string, token: string) {
    const resp = await storeFetch(`/store/carts/${cartId}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, token)
    expect(resp.status).toBe(200)
    return (await resp.json()) as { quote_revision: string; cart: { total: number } }
  }

  it("exposes SEP Rial bounds through GET /store/payment-providers when SEP is available", async () => {
    const resp = await storeFetch(`/store/payment-providers?region_id=${encodeURIComponent(regionId)}`)
    expect(resp.status).toBe(200)
    expect(resp.headers.get("cache-control")).toBe("no-store")
    const body = await resp.json()
    const sepProvider = body.payment_providers.find((provider: { id: string }) => provider.id === SEP_PROVIDER_ID)
    expect(sepProvider).toMatchObject({
      id: SEP_PROVIDER_ID,
      min_amount: SEP_MIN_AMOUNT_RIAL,
      max_amount: SEP_MAX_AMOUNT_RIAL,
    })

    const previousPaused = process.env.SEP_ADMISSION_PAUSED
    process.env.SEP_ADMISSION_PAUSED = "true"
    try {
      const pausedResp = await storeFetch(`/store/payment-providers?region_id=${encodeURIComponent(regionId)}`)
      expect(pausedResp.status).toBe(200)
      const pausedBody = await pausedResp.json()
      expect(pausedBody.payment_providers.some((provider: { id: string }) => provider.id === SEP_PROVIDER_ID)).toBe(false)
    } finally {
      if (previousPaused === undefined) delete process.env.SEP_ADMISSION_PAUSED
      else process.env.SEP_ADMISSION_PAUSED = previousPaused
    }
  })

  it("publishes the narrowed checkout bounds and preserves the terminal cap", async () => {
    const savedEnv = process.env
    process.env = {
      ...savedEnv,
      SEP_MIN_AMOUNT_RIAL: "50000",
      SEP_MAX_AMOUNT_RIAL: "250000",
    }
    try {
      const url = `/store/payment-providers?region_id=${encodeURIComponent(regionId)}`
      const response = await storeFetch(url)
      expect(response.status).toBe(200)
      expect((await response.json()).payment_providers).toContainEqual(
        expect.objectContaining({ id: SEP_PROVIDER_ID, min_amount: 50_000, max_amount: 250_000 }),
      )

      process.env.SEP_MAX_AMOUNT_RIAL = "2000000000"
      const cappedResponse = await storeFetch(url)
      expect(cappedResponse.status).toBe(200)
      expect((await cappedResponse.json()).payment_providers).toContainEqual(
        expect.objectContaining({ id: SEP_PROVIDER_ID, max_amount: SEP_MAX_AMOUNT_RIAL }),
      )
    } finally {
      process.env = savedEnv
    }
  })

  it.each([
    { amount: 9_999, valid: false },
    { amount: 10_000, valid: true },
    { amount: 10_001, valid: true },
    { amount: 999_999_999, valid: true },
    { amount: 1_000_000_000, valid: true },
    { amount: 1_000_000_001, valid: false },
  ])("enforces direct checkout SEP boundary for %j", async ({ amount, valid }) => {
    const customer = await createCustomer()
    const variantId = await createProductWithVariant(amount, `Bound-${amount}`)
    const cart = await createReadyCart(customer, variantId)
    const { quote_revision } = await refreshQuote(cart.id, customer.token)

    const admissionsService = checkoutAdmissions(app.container)
    const fixturesBefore = await admissionsService.listSepGatewayFixtures({}, {})
    const res = await storeFetch(`/store/carts/${cart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision }),
    }, customer.token)

    if (!valid) {
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ code: SEP_AMOUNT_OUT_OF_RANGE_CODE })
      const admissions = await admissionsService.listCheckoutAdmissions({ cart_id: cart.id })
      expect(admissions).toHaveLength(0)
      const { data: paymentCollectionLinks } = await app.container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "cart_payment_collection",
        fields: ["payment_collection_id"],
        filters: { cart_id: cart.id },
      })
      expect(paymentCollectionLinks).toHaveLength(0)
      const fixturesAfter = await admissionsService.listSepGatewayFixtures({}, {})
      expect(fixturesAfter).toHaveLength(fixturesBefore.length)
    } else {
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.status).toBe("ready")
      expect(body.payment_url).toBeTruthy()
      expect(body.result_id).toBeTruthy()
    }
  })

  it("evaluates repriced cart total after shipping and discount, and resumes existing attempt via stored evidence", async () => {
    const customer = await createCustomer()
    // 6,000 item + 5,000 paid shipping = 11,000 IRR (valid); 6,000 item + 0 free shipping = 6,000 IRR (invalid).
    const variantId = await createProductWithVariant(6_000, "ShippingBound")
    const paidShipCart = await createReadyCart(customer, variantId, paidShippingOptionId)
    const { quote_revision: paidRev, cart: paidRepriced } = await refreshQuote(paidShipCart.id, customer.token)
    expect(paidRepriced.total).toBe(11_000)

    const validResp = await storeFetch(`/store/carts/${paidShipCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: paidRev }),
    }, customer.token)
    expect(validResp.status).toBe(200)
    const firstBody = await validResp.json()
    expect(firstBody.status).toBe("ready")

    // Existing active attempt returns 409 SEP_PAYMENT_ATTEMPT_BLOCKED without issuing a second link, even when admission is paused.
    const previousPaused = process.env.SEP_ADMISSION_PAUSED
    process.env.SEP_ADMISSION_PAUSED = "true"
    try {
      const resumeResp = await storeFetch(`/store/carts/${paidShipCart.id}/sep-payment`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: paidRev }),
      }, customer.token)
      expect(resumeResp.status).toBe(409)
      const resumeBody = await resumeResp.json()
      expect(resumeBody).toMatchObject({
        code: "SEP_PAYMENT_ATTEMPT_BLOCKED",
        attempt_id: firstBody.result_id,
      })
      expect(resumeBody.code).not.toBe(SEP_AMOUNT_OUT_OF_RANGE_CODE)
      expect(typeof resumeBody.retry_wait_seconds).toBe("number")
      expect(resumeBody.payment_url).toBeUndefined()
    } finally {
      if (previousPaused === undefined) delete process.env.SEP_ADMISSION_PAUSED
      else process.env.SEP_ADMISSION_PAUSED = previousPaused
    }

    // Discount pushing cart below SEP minimum rejects with sep_amount_out_of_range before gateway calls.
    const promoCode = `PROMO_${randomUUID().slice(0, 8).toUpperCase()}`
    await createPromotionsWorkflow(app.container).run({
      input: {
        promotionsData: [{
          code: promoCode,
          type: "standard",
          status: "active",
          is_automatic: false,
          application_method: {
            type: "fixed",
            target_type: "items",
            allocation: "across",
            value: 1_000,
            currency_code: "irr",
          },
        }],
      },
    })
    const discountVariantId = await createProductWithVariant(10_500, "DiscountBound")
    const discountedCart = await createReadyCart(customer, discountVariantId, freeShippingOptionId, promoCode)
    const { quote_revision: discountRev, cart: discountedRepriced } = await refreshQuote(discountedCart.id, customer.token)
    expect(discountedRepriced.total).toBe(9_500)

    const rejectedResp = await storeFetch(`/store/carts/${discountedCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: discountRev }),
    }, customer.token)
    expect(rejectedResp.status).toBe(400)
    expect(await rejectedResp.json()).toMatchObject({ code: SEP_AMOUNT_OUT_OF_RANGE_CODE })
  })

  it("allows full wallet checkout above SEP maximum while rejecting SEP checkout for the same cart", async () => {
    const aboveMaxAmount = SEP_MAX_AMOUNT_RIAL + 1
    const customer = await createCustomer(aboveMaxAmount)
    const variantId = await createProductWithVariant(aboveMaxAmount, "AboveMaxWallet")
    const cart = await createReadyCart(customer, variantId)
    const { quote_revision } = await refreshQuote(cart.id, customer.token)

    // SEP rejects above maximum without creating an admission or gateway request.
    const sepResp = await storeFetch(`/store/carts/${cart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision }),
    }, customer.token)
    expect(sepResp.status).toBe(400)
    expect(await sepResp.json()).toMatchObject({ code: SEP_AMOUNT_OUT_OF_RANGE_CODE })

    // Full wallet checkout succeeds for the same cart above SEP maximum.
    const walletResp = await storeFetch(`/store/carts/${cart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision }),
    }, customer.token)
    expect(walletResp.status).toBe(201)
    const walletBody = await walletResp.json()
    expect(walletBody.success).toBe(true)
    expect(walletBody.order_id).toBeTruthy()
    const [account] = await customer.storeCredit.listStoreCreditAccounts({ id: customer.wallet.id })
    expect(MathBN.convert(account.balance).toNumber()).toBe(0)
  })

  it.each([
    { amount: 9_999, valid: false },
    { amount: 10_000, valid: true },
    { amount: 10_001, valid: true },
    { amount: 999_999_999, valid: true },
    { amount: 1_000_000_000, valid: true },
    { amount: 1_000_000_001, valid: false },
  ])("enforces SEP wallet top-up boundary for %j without gateway calls on invalid amounts", async ({ amount, valid }) => {
    const customer = await createCustomer()
    const topUps = app.container.resolve<WalletTopUpService>(WALLET_TOP_UP_MODULE)
    const admissionsService = app.container.resolve<CheckoutAdmissionService>(CHECKOUT_ADMISSION_MODULE)
    const fixturesBefore = await admissionsService.listSepGatewayFixtures({}, {})
    const idempotencyKey = `wtu_bound_${amount}_${randomUUID()}`

    const res = await storeFetch("/store/wallet/top-up/initiate", {
      method: "POST",
      body: JSON.stringify({
        amount,
        method: "sep",
        idempotency_key: idempotencyKey,
      }),
    }, customer.token)

    if (!valid) {
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ code: SEP_AMOUNT_OUT_OF_RANGE_CODE })
      const created = await topUps.listWalletTopUps({ customer_id: customer.id, idempotency_key: idempotencyKey })
      expect(created).toHaveLength(0)
      const fixturesAfter = await admissionsService.listSepGatewayFixtures({}, {})
      expect(fixturesAfter).toHaveLength(fixturesBefore.length)
    } else {
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.top_up.amount).toBe(amount)
      expect(body.payment.redirect_url).toBeTruthy()
    }
  })

  it("preserves narrowed wallet top-up env bounds within SEP terminal limits", async () => {
    const prevMin = process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT
    const prevMax = process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT
    process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = "50000"
    process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = "250000"

    try {
      const customer = await createCustomer()
      const providersResp = await storeFetch(`/store/payment-providers?region_id=${encodeURIComponent(regionId)}`)
      expect(providersResp.status).toBe(200)
      const providersBody = await providersResp.json()
      expect(
        providersBody.payment_providers.find((provider: { id: string }) => provider.id === SEP_PROVIDER_ID),
      ).toMatchObject({
        id: SEP_PROVIDER_ID,
        min_amount: SEP_MIN_AMOUNT_RIAL,
        max_amount: SEP_MAX_AMOUNT_RIAL,
      })

      const walletResp = await storeFetch("/store/customers/me/wallet", {}, customer.token)
      expect(walletResp.status).toBe(200)
      const walletBody = await walletResp.json()
      expect(walletBody.top_up.methods.sep).toMatchObject({
        enabled: true,
        eligible: true,
        min_amount: 50_000,
        max_amount: 250_000,
      })

      const belowNarrow = await storeFetch("/store/wallet/top-up/initiate", {
        method: "POST",
        body: JSON.stringify({ amount: 49_999, method: "sep", idempotency_key: `narrow_low_${randomUUID()}` }),
      }, customer.token)
      expect(belowNarrow.status).toBe(400)
      expect(await belowNarrow.json()).toMatchObject({ code: SEP_AMOUNT_OUT_OF_RANGE_CODE })

      const aboveNarrow = await storeFetch("/store/wallet/top-up/initiate", {
        method: "POST",
        body: JSON.stringify({ amount: 250_001, method: "sep", idempotency_key: `narrow_high_${randomUUID()}` }),
      }, customer.token)
      expect(aboveNarrow.status).toBe(400)
      expect(await aboveNarrow.json()).toMatchObject({ code: SEP_AMOUNT_OUT_OF_RANGE_CODE })

      const insideNarrow = await storeFetch("/store/wallet/top-up/initiate", {
        method: "POST",
        body: JSON.stringify({ amount: 50_000, method: "sep", idempotency_key: `narrow_ok_${randomUUID()}` }),
      }, customer.token)
      expect(insideNarrow.status).toBe(200)
    } finally {
      if (prevMin === undefined) delete process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT
      else process.env.WALLET_TOP_UP_SEP_MIN_AMOUNT = prevMin
      if (prevMax === undefined) delete process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT
      else process.env.WALLET_TOP_UP_SEP_MAX_AMOUNT = prevMax
    }
  })
})
