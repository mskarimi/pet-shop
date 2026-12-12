import { randomUUID } from "node:crypto"
import { createRequire } from "node:module"
import { createConnection, type AddressInfo } from "node:net"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import loadMedusa from "@medusajs/medusa/loaders/index"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createServiceZonesWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"

import { JIBIMO_PAYMENT_PROVIDER_ID } from "../../src/modules/payment-jibimo/utils"

const medusaRequire = createRequire(require.resolve("@medusajs/medusa/package.json"))
type ExpressApp = Parameters<typeof loadMedusa>[0]["expressApp"]

jest.setTimeout(120_000)

function checkTestService(url: URL, defaultPort: number) {
  return new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || defaultPort) })
    socket.setTimeout(2_000, () => socket.destroy(new Error("Local test service timed out.")))
    socket.once("error", reject)
    socket.once("connect", () => {
      socket.destroy()
      resolve()
    })
  })
}

describe("Cart repricing and quote enforcement on legacy Jibimo provider", () => {
  let app: { container: any; baseUrl: string; shutdown: () => Promise<void> }
  let regionId: string
  let salesChannelId: string
  let publishableKey: string
  let freeShippingOptionId: string
  let adminToken: string

  beforeAll(async () => {
    const db = process.env.SEP_INTEGRATION_DATABASE_URL
    const redis = process.env.SEP_INTEGRATION_REDIS_URL
    if (!db || !redis) throw new Error("Set SEP_INTEGRATION_DATABASE_URL and SEP_INTEGRATION_REDIS_URL.")
    const dbUrl = new URL(db)
    const redisUrl = new URL(redis)
    const loopback = ["localhost", "127.0.0.1", "[::1]"]
    if (!loopback.includes(dbUrl.hostname) || dbUrl.pathname !== "/sep_integration_local" || !loopback.includes(redisUrl.hostname) || redisUrl.pathname !== "/15") {
      throw new Error("Requires sep_integration_local and Redis DB 15.")
    }
    await checkTestService(dbUrl, 5432)
    await checkTestService(redisUrl, 6379)

    const envKeys = [
      "DATABASE_URL", "REDIS_URL", "PAYMENT_PROVIDER_MODE", "JIBIMO_PROVIDER_MODE",
      "JIBIMO_MOCK_ENABLED", "SEP_TEST_PROVIDER", "SEP_PROVIDER_MODE",
      "STOREFRONT_PUBLIC_ORIGIN", "JWT_SECRET", "SMS_PROVIDER", "BACKEND_PUBLIC_URL",
    ] as const
    const previous = new Map<string, string | undefined>(envKeys.map((k) => [k, process.env[k]]))

    process.env.DATABASE_URL = db
    process.env.REDIS_URL = redis
    process.env.PAYMENT_PROVIDER_MODE = "mock"
    delete process.env.JIBIMO_PROVIDER_MODE
    process.env.JIBIMO_MOCK_ENABLED = "true"
    process.env.SEP_TEST_PROVIDER = "true"
    process.env.SEP_PROVIDER_MODE = "disabled"
    process.env.STOREFRONT_PUBLIC_ORIGIN = "http://127.0.0.1:8000"
    process.env.JWT_SECRET = "sep-test-jwt"
    process.env.SMS_PROVIDER = "disabled"

    const express: () => ExpressApp = medusaRequire("express")
    const loaded = await loadMedusa({ directory: process.cwd(), expressApp: express() })
    const server = await new Promise<ReturnType<ExpressApp["listen"]>>((resolve, reject) => {
      const handle = loaded.app.listen(0, "127.0.0.1", () => resolve(handle))
      handle.once("error", reject)
    })
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    process.env.BACKEND_PUBLIC_URL = baseUrl

    app = {
      container: loaded.container,
      baseUrl,
      async shutdown() {
        try {
          await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()))
          await loaded.shutdown()
        } finally {
          for (const [k, v] of previous) {
            if (v === undefined) delete process.env[k]
            else process.env[k] = v
          }
        }
      },
    }

    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `Jibimo reprice ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: regionId }, update: { payment_providers: [JIBIMO_PAYMENT_PROVIDER_ID] } },
    })
    const channel = await container.resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: `Jibimo ch ${suffix}` })
    salesChannelId = channel.id
    const { result: [key] } = await createApiKeysWorkflow(container).run({
      input: { api_keys: [{ title: `Jibimo key ${suffix}`, type: "publishable", created_by: "" }] },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    publishableKey = key.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Jibimo loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: location.id, add: [salesChannelId] } })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Jibimo profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({ name: `Jibimo set ${suffix}`, type: "shipping" })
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
          name: `Jibimo zone ${suffix}`,
          fulfillment_set_id: fulfillmentSet.id,
          geo_zones: [{ type: "country", country_code: "ir" }],
        }],
      },
    })
    const { result: [shippingOption] } = await createShippingOptionsWorkflow(container).run({
      input: [{
        name: "ارسال رایگان",
        price_type: "flat",
        service_zone_id: zone.id,
        shipping_profile_id: profile.id,
        provider_id: "manual_manual",
        type: { label: "Free", description: "Free", code: `free-${suffix}` },
        prices: [{ region_id: regionId, amount: 0 }],
        rules: [],
      }],
    })
    freeShippingOptionId = shippingOption.id

    const admin = await container.resolve(Modules.USER).createUsers({ email: `jibimo-admin-${suffix}@example.test` })
    adminToken = generateJwtToken(
      { actor_id: admin.id, actor_type: "user", auth_identity_id: `jibimo-admin-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  it("enforces quote_revision, rejects stale quotes with 409 and refreshes payment collection, and creates session on updated quote", async () => {
    const suffix = randomUUID()
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({
      email: `jibimo-cust-${suffix}@example.test`,
      has_account: true,
    })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `jcust-${suffix}` },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )

    const { result: [prodA] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Jibimo A ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-a-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 40_000, currency_code: "irr" }],
          }],
        }],
      },
    })
    const { result: [prodB] } = await createProductsWorkflow(app.container).run({
      input: {
        products: [{
          title: `Jibimo B ${suffix}`,
          status: "published",
          sales_channels: [{ id: salesChannelId }],
          options: [{ title: "Size", values: ["Standard"] }],
          variants: [{
            title: "Standard",
            sku: `jib-b-${suffix}`,
            manage_inventory: false,
            options: { Size: "Standard" },
            prices: [{ amount: 60_000, currency_code: "irr" }],
          }],
        }],
      },
    })

    const storeFetch = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-publishable-api-key": publishableKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      })

    const adminPost = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(body),
      })

    const cart = (await (await storeFetch("/store/carts", {
      region_id: regionId,
      sales_channel_id: salesChannelId,
      email: customer.email,
      shipping_address: { address_1: "1 Street", city: "Tehran", country_code: "ir" },
    })).json()).cart

    await storeFetch(`/store/carts/${cart.id}/line-items`, { variant_id: prodA.variants[0].id, quantity: 1 })
    await storeFetch(`/store/carts/${cart.id}/line-items`, { variant_id: prodB.variants[0].id, quantity: 1 })
    await storeFetch(`/store/carts/${cart.id}/shipping-methods`, { option_id: freeShippingOptionId })

    const quote1 = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, {})).json()
    expect(quote1.cart.total).toBe(100_000)

    const pcResp = await storeFetch("/store/payment-collections", { cart_id: cart.id })
    expect(pcResp.status).toBe(200)
    const pc = (await pcResp.json()).payment_collection

    // Missing quote_revision -> 400
    const missingRev = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id },
    })
    expect(missingRev.status).toBe(400)

    // Create valid session at 100,000 IRR
    const okSession1 = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: quote1.quote_revision },
    })
    expect(okSession1.status).toBe(200)

    // Equal totals with changed line prices: 40k+60k -> 50k+50k
    expect((await adminPost(`/admin/products/${prodA.id}/variants/${prodA.variants[0].id}`, {
      prices: [{ amount: 50_000, currency_code: "irr" }],
    })).status).toBe(200)
    expect((await adminPost(`/admin/products/${prodB.id}/variants/${prodB.variants[0].id}`, {
      prices: [{ amount: 50_000, currency_code: "irr" }],
    })).status).toBe(200)

    const equalConflict = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: quote1.quote_revision },
    })
    expect(equalConflict.status).toBe(409)
    const equalConflictBody = await equalConflict.json()
    expect(equalConflictBody).toMatchObject({
      code: "cart_price_changed",
      previous_total: 100_000,
      current_total: 100_000,
    })

    // Stale session was invalidated despite equal total
    const paymentModule = app.container.resolve(Modules.PAYMENT)
    const refreshedCollection = await paymentModule.retrievePaymentCollection(pc.id, { relations: ["payment_sessions"] })
    expect(refreshedCollection.payment_sessions).toHaveLength(0)

    // Price increase 50k+50k -> 70k+50k (120,000 IRR)
    expect((await adminPost(`/admin/products/${prodA.id}/variants/${prodA.variants[0].id}`, {
      prices: [{ amount: 70_000, currency_code: "irr" }],
    })).status).toBe(200)

    const incConflict = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: equalConflictBody.quote_revision },
    })
    expect(incConflict.status).toBe(409)
    const incConflictBody = await incConflict.json()
    expect(incConflictBody).toMatchObject({
      code: "cart_price_changed",
      previous_total: 100_000,
      current_total: 120_000,
    })

    // Resubmit with new quote_revision -> 200 with session amount 120,000 IRR
    const okSession2 = await storeFetch(`/store/payment-collections/${pc.id}/payment-sessions`, {
      provider_id: JIBIMO_PAYMENT_PROVIDER_ID,
      data: { cart_id: cart.id, quote_revision: incConflictBody.quote_revision },
    })
    expect(okSession2.status).toBe(200)
    const okBody = await okSession2.json()
    const jibSession = okBody.payment_collection.payment_sessions.find(
      (s: { provider_id: string }) => s.provider_id === JIBIMO_PAYMENT_PROVIDER_ID,
    )
    expect(Number(jibSession.amount)).toBe(120_000)
    expect(jibSession.data.payment_url).toBeTruthy()
  })
})
