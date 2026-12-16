import { randomUUID } from "node:crypto"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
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
  updateProductsWorkflow,
  updateRegionsWorkflow,
} from "@medusajs/medusa/core-flows"
import type { IStoreCreditModuleService } from "@medusajs/loyalty-plugin/types"
import { addStoreCreditsToCartWorkflow } from "@medusajs/loyalty-plugin/workflows"

import { SEP_PROVIDER_ID } from "../../src/modules/payment-sep/capture-state"
import { checkoutAdmissions } from "../../src/workflows/cart/admission"
import { loadCartForQuote } from "../../src/workflows/cart/cart-quote"
import { reconcileFixtureSep } from "../../src/workflows/cart/reconcile-fixture-sep"
import { startSepTestApp } from "../sep-app"

jest.setTimeout(120_000)

describe("Cart repricing and reviewed quote enforcement", () => {
  let app: Awaited<ReturnType<typeof startSepTestApp>>
  let regionId: string
  let salesChannelId: string
  let otherSalesChannelId: string
  let publishableKey: string
  let otherPublishableKey: string
  let freeShippingOptionId: string
  let adminToken: string

  beforeAll(async () => {
    app = await startSepTestApp()
    const { container } = app
    const suffix = randomUUID()
    const { result: [region] } = await createRegionsWorkflow(container).run({
      input: { regions: [{ name: `Reprice region ${suffix}`, currency_code: "irr" }] },
    })
    regionId = region.id
    await updateRegionsWorkflow(container).run({
      input: { selector: { id: regionId }, update: { payment_providers: [SEP_PROVIDER_ID] } },
    })
    const salesChannelModule = container.resolve(Modules.SALES_CHANNEL)
    const channel = await salesChannelModule.createSalesChannels({ name: `Reprice channel ${suffix}` })
    salesChannelId = channel.id
    const otherChannel = await salesChannelModule.createSalesChannels({ name: `Reprice other ${suffix}` })
    otherSalesChannelId = otherChannel.id

    const { result: [key, otherKey] } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          { title: `Reprice key ${suffix}`, type: "publishable", created_by: "" },
          { title: `Reprice other key ${suffix}`, type: "publishable", created_by: "" },
        ],
      },
    })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [salesChannelId] } })
    await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: otherKey.id, add: [otherSalesChannelId] } })
    publishableKey = key.token
    otherPublishableKey = otherKey.token

    const { result: [location] } = await createStockLocationsWorkflow(container).run({
      input: { locations: [{ name: `Reprice loc ${suffix}` }] },
    })
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: location.id, add: [salesChannelId] },
    })
    const fulfillment = container.resolve(Modules.FULFILLMENT)
    const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: `Reprice profile ${suffix}`, type: "default" }] },
    })
    const fulfillmentSet = await fulfillment.createFulfillmentSets({
      name: `Reprice set ${suffix}`, type: "shipping",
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
          name: `Reprice zone ${suffix}`,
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

    const admin = await container.resolve(Modules.USER).createUsers({ email: `reprice-admin-${suffix}@example.test` })
    adminToken = generateJwtToken(
      {
        actor_id: admin.id,
        actor_type: "user",
        auth_identity_id: `admin-${suffix}`,
        app_metadata: { roles: ["role_super_admin"] },
      },
      { secret: "sep-test-jwt", expiresIn: "10m" },
    )
  })

  afterAll(async () => {
    await app?.shutdown()
  })

  function storeFetch(path: string, init?: RequestInit, token?: string, key = publishableKey) {
    return fetch(`${app.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "x-publishable-api-key": key,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    })
  }

  function adminPost(path: string, body: unknown) {
    return fetch(`${app.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify(body),
    })
  }

  async function createCustomer(walletBalance = 0) {
    const suffix = randomUUID()
    const email = `reprice-cust-${suffix}@example.test`
    const customer = await app.container.resolve(Modules.CUSTOMER).createCustomers({ email, has_account: true })
    const token = generateJwtToken(
      { actor_id: customer.id, actor_type: "customer", auth_identity_id: `cust-${suffix}` },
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

  async function createProductWithVariant(amount: number, label = "Variant") {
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
    return { productId: product.id, variantId: product.variants[0].id }
  }

  async function createReadyCustomerCart(
    customer: Awaited<ReturnType<typeof createCustomer>>,
    variants: Array<{ variantId: string; quantity: number }>,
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

    for (const item of variants) {
      const addResp = await storeFetch(`/store/carts/${cart.id}/line-items`, {
        method: "POST",
        body: JSON.stringify({ variant_id: item.variantId, quantity: item.quantity }),
      }, customer.token)
      expect(addResp.status).toBe(200)
    }

    const shipResp = await storeFetch(`/store/carts/${cart.id}/shipping-methods`, {
      method: "POST",
      body: JSON.stringify({ option_id: freeShippingOptionId }),
    }, customer.token)
    expect(shipResp.status).toBe(200)
    return (await shipResp.json()).cart
  }

  async function ordersFor(cartId: string) {
    const query = app.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
    return data
  }

  it("reproduces stale GET cart pricing and fixes it with guarded refresh-pricing for increase and decrease", async () => {
    const { productId, variantId } = await createProductWithVariant(50_000, "Baseline")

    const cartAResp = await storeFetch("/store/carts", {
      method: "POST",
      body: JSON.stringify({ region_id: regionId, sales_channel_id: salesChannelId }),
    })
    expect(cartAResp.status).toBe(200)
    const cartA = (await cartAResp.json()).cart

    const addedA = (await (await storeFetch(`/store/carts/${cartA.id}/line-items`, {
      method: "POST",
      body: JSON.stringify({ variant_id: variantId, quantity: 1 }),
    })).json()).cart
    expect(addedA.items[0].unit_price).toBe(50_000)
    expect(addedA.total).toBe(50_000)

    // Increase: 50,000 -> 75,000 IRR
    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: 75_000, currency_code: "irr" }],
    })).status).toBe(200)

    const prodAfterInc = await (await storeFetch(`/store/products/${productId}?region_id=${regionId}&fields=*variants.calculated_price`)).json()
    expect(prodAfterInc.product.variants[0].calculated_price.calculated_amount).toBe(75_000)

    // GET stays stale without refresh
    const staleAfterInc = await (await storeFetch(`/store/carts/${cartA.id}`)).json()
    expect(staleAfterInc.cart.items[0].unit_price).toBe(50_000)
    expect(staleAfterInc.cart.total).toBe(50_000)

    // Control Cart B
    const cartB = (await (await storeFetch("/store/carts", {
      method: "POST",
      body: JSON.stringify({ region_id: regionId, sales_channel_id: salesChannelId }),
    })).json()).cart
    const addedB = (await (await storeFetch(`/store/carts/${cartB.id}/line-items`, {
      method: "POST",
      body: JSON.stringify({ variant_id: variantId, quantity: 1 }),
    })).json()).cart
    expect(addedB.total).toBe(75_000)

    // Refresh Cart A -> updates to 75,000
    const refreshIncResp = await storeFetch(`/store/carts/${cartA.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(refreshIncResp.status).toBe(200)
    const refreshInc = await refreshIncResp.json()
    expect(refreshInc).toMatchObject({
      price_changed: true,
      quote_revision: expect.stringMatching(/^cqv1_/),
      cart: { total: 75_000 },
    })
    expect(refreshInc.cart.items[0].unit_price).toBe(75_000)

    // Repeat refresh without changes -> price_changed false, identical quote_revision
    const repeatRefresh = await (await storeFetch(`/store/carts/${cartA.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    })).json()
    expect(repeatRefresh.price_changed).toBe(false)
    expect(repeatRefresh.quote_revision).toBe(refreshInc.quote_revision)

    // Decrease: 75,000 -> 35,000 IRR
    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: 35_000, currency_code: "irr" }],
    })).status).toBe(200)

    const staleAfterDec = await (await storeFetch(`/store/carts/${cartA.id}`)).json()
    expect(staleAfterDec.cart.total).toBe(75_000)

    const refreshDec = await (await storeFetch(`/store/carts/${cartA.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    })).json()
    expect(refreshDec.price_changed).toBe(true)
    expect(refreshDec.cart.items[0].unit_price).toBe(35_000)
    expect(refreshDec.cart.total).toBe(35_000)
  })

  it("enforces guest vs customer ownership and sales-channel boundaries on refresh-pricing", async () => {
    const owner = await createCustomer()
    const other = await createCustomer()
    const { variantId } = await createProductWithVariant(40_000, "Boundary")

    // Guest cart allowed anonymously with matching publishable key
    const guestCart = (await (await storeFetch("/store/carts", {
      method: "POST",
      body: JSON.stringify({ region_id: regionId, sales_channel_id: salesChannelId }),
    })).json()).cart
    await storeFetch(`/store/carts/${guestCart.id}/line-items`, {
      method: "POST",
      body: JSON.stringify({ variant_id: variantId, quantity: 1 }),
    })
    const guestUpdate = await storeFetch(`/store/carts/${guestCart.id}`, {
      method: "POST",
      body: JSON.stringify({ email: `guest-${guestCart.id}@example.com` }),
    })
    expect(guestUpdate.status).toBe(200)
    expect((await guestUpdate.json()).cart.customer_id).toBeTruthy()
    expect((await storeFetch(`/store/carts/${guestCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    })).status).toBe(200)
    expect((await storeFetch(`/store/carts/${guestCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, undefined, otherPublishableKey)).status).toBe(404)

    // Owned cart rejects anonymous (401) and foreign customer (403)
    const ownedCart = await createReadyCustomerCart(owner, [{ variantId, quantity: 1 }])
    const anonymousRefresh = await storeFetch(`/store/carts/${ownedCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    })
    expect(anonymousRefresh.status).toBe(401)
    expect((await anonymousRefresh.json()).code).toBe("cart_owner_auth_required")
    expect((await storeFetch(`/store/carts/${ownedCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, other.token)).status).toBe(403)
    expect((await storeFetch(`/store/carts/${ownedCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, owner.token)).status).toBe(200)
  })

  it("preserves custom-priced lines and returns 400 price_unavailable when catalog price or product is unavailable", async () => {
    const customer = await createCustomer()
    const { productId, variantId } = await createProductWithVariant(55_000, "CustomAndUnavailable")

    const cartService = app.container.resolve(Modules.CART)
    const customCart = await cartService.createCarts({
      customer_id: customer.id,
      email: customer.email,
      region_id: regionId,
      sales_channel_id: salesChannelId,
      currency_code: "irr",
      items: [{ title: "Custom line", quantity: 1, unit_price: 88_000, is_custom_price: true, requires_shipping: false }],
    })
    const customRefresh = await storeFetch(`/store/carts/${customCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)
    expect(customRefresh.status).toBe(200)
    const customBody = await customRefresh.json()
    expect(customBody.cart.items[0].unit_price).toBe(88_000)
    expect(customBody.cart.total).toBe(88_000)

    const standardCart = await createReadyCustomerCart(customer, [{ variantId, quantity: 1 }])
    // Remove IRR price
    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [],
    })).status).toBe(200)
    const missingPriceResp = await storeFetch(`/store/carts/${standardCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)
    expect(missingPriceResp.status).toBe(400)
    expect(await missingPriceResp.json()).toMatchObject({ code: "price_unavailable" })

    // Restore price, then unpublish product
    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: 55_000, currency_code: "irr" }],
    })).status).toBe(200)
    await updateProductsWorkflow(app.container).run({
      input: { products: [{ id: productId, status: "draft" }] },
    })
    const unpublishedResp = await storeFetch(`/store/carts/${standardCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)
    expect(unpublishedResp.status).toBe(400)
    expect(await unpublishedResp.json()).toMatchObject({ code: "price_unavailable" })
  })

  it("re-evaluates promotions and quantity-break price lists cleanly with stable quote revisions", async () => {
    const customer = await createCustomer()
    const { productId, variantId } = await createProductWithVariant(100_000, "PromoRule")
    const promoCode = `SALE20_${randomUUID().slice(0, 6).toUpperCase()}`

    await createPromotionsWorkflow(app.container).run({
      input: {
        promotionsData: [{
          code: promoCode,
          type: "standard",
          status: "active",
          application_method: {
            type: "percentage",
            target_type: "items",
            allocation: "across",
            value: 10,
            currency_code: "irr",
          },
        }],
      },
    })

    // Quantity break price list: qty >= 2 drops unit price from 100,000 to 80,000
    const priceListResp = await adminPost("/admin/price-lists", {
      title: `Bulk ${randomUUID()}`,
      description: "Quantity break",
      type: "sale",
      status: "active",
      prices: [{
        variant_id: variantId,
        currency_code: "irr",
        amount: 80_000,
        min_quantity: 2,
      }],
    })
    expect(priceListResp.status).toBe(200)

    const cart = await createReadyCustomerCart(customer, [{ variantId, quantity: 2 }])
    expect((await storeFetch(`/store/carts/${cart.id}/promotions`, {
      method: "POST",
      body: JSON.stringify({ promo_codes: [promoCode] }),
    }, customer.token)).status).toBe(200)

    // 2 * 80,000 = 160,000, 10% promo = 16,000 -> total 144,000
    const refresh1 = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(refresh1.cart.items[0].unit_price).toBe(80_000)
    expect(refresh1.cart.total).toBe(144_000)

    // Repeating refresh without catalog edits MUST return the exact same quote_revision (no volatile row ID drift)
    const refresh2 = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(refresh2.price_changed).toBe(false)
    expect(refresh2.quote_revision).toBe(refresh1.quote_revision)

    // Now update the base variant and check Admin price change re-evaluates promo
    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: 120_000, currency_code: "irr" }],
    })).status).toBe(200)
    // Wait: price list qty>=2 still overrides at 80,000; update qty to 1 to test base price + 10% promo!
    expect((await storeFetch(`/store/carts/${cart.id}/line-items/${refresh1.cart.items[0].id}`, {
      method: "POST",
      body: JSON.stringify({ quantity: 1 }),
    }, customer.token)).status).toBe(200)
    const refresh3 = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(refresh3.cart.items[0].unit_price).toBe(120_000)
    expect(refresh3.cart.total).toBe(108_000)
  })

  it("enforces reviewed quote on SEP and Wallet across review-to-submit edits, equal totals, unrelated edits, and missing revision", async () => {
    const customer = await createCustomer(500_000)
    const itemA = await createProductWithVariant(40_000, "ItemA")
    const itemB = await createProductWithVariant(60_000, "ItemB")
    const unrelated = await createProductWithVariant(25_000, "Unrelated")
    const admissions = checkoutAdmissions(app.container)

    // 1. Missing quote_revision returns 400 with zero side effects
    const sepCart = await createReadyCustomerCart(customer, [
      { variantId: itemA.variantId, quantity: 1 },
      { variantId: itemB.variantId, quantity: 1 },
    ])
    const missingSep = await storeFetch(`/store/carts/${sepCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)
    expect(missingSep.status).toBe(400)
    expect(await missingSep.json()).toMatchObject({ code: "quote_revision_required" })
    expect(await admissions.listCheckoutAdmissions({ cart_id: sepCart.id })).toHaveLength(0)

    const initialSepRefresh = await (await storeFetch(`/store/carts/${sepCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(initialSepRefresh.cart.total).toBe(100_000)

    // 2. Unrelated variant edit leaves quote_revision unchanged
    expect((await adminPost(`/admin/products/${unrelated.productId}/variants/${unrelated.variantId}`, {
      prices: [{ amount: 99_000, currency_code: "irr" }],
    })).status).toBe(200)
    const afterUnrelated = await (await storeFetch(`/store/carts/${sepCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(afterUnrelated.quote_revision).toBe(initialSepRefresh.quote_revision)
    expect(afterUnrelated.price_changed).toBe(false)

    // 3. Equal totals with changed line prices: 40k+60k -> 50k+50k (total remains 100,000 IRR)
    expect((await adminPost(`/admin/products/${itemA.productId}/variants/${itemA.variantId}`, {
      prices: [{ amount: 50_000, currency_code: "irr" }],
    })).status).toBe(200)
    expect((await adminPost(`/admin/products/${itemB.productId}/variants/${itemB.variantId}`, {
      prices: [{ amount: 50_000, currency_code: "irr" }],
    })).status).toBe(200)

    const sepEqualConflictResp = await storeFetch(`/store/carts/${sepCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: initialSepRefresh.quote_revision }),
    }, customer.token)
    expect(sepEqualConflictResp.status).toBe(409)
    const sepEqualConflict = await sepEqualConflictResp.json()
    expect(sepEqualConflict).toMatchObject({
      type: "conflict",
      code: "cart_price_changed",
      previous_total: 100_000,
      current_total: 100_000,
      currency_code: "irr",
      quote_revision: expect.stringMatching(/^cqv1_/),
    })
    expect(sepEqualConflict.quote_revision).not.toBe(initialSepRefresh.quote_revision)
    expect(await admissions.listCheckoutAdmissions({ cart_id: sepCart.id })).toHaveLength(0)

    // 4. Price increase between review and submit (50k+50k -> 65k+50k = 115,000)
    expect((await adminPost(`/admin/products/${itemA.productId}/variants/${itemA.variantId}`, {
      prices: [{ amount: 65_000, currency_code: "irr" }],
    })).status).toBe(200)
    const sepIncConflictResp = await storeFetch(`/store/carts/${sepCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: sepEqualConflict.quote_revision }),
    }, customer.token)
    expect(sepIncConflictResp.status).toBe(409)
    const sepIncConflict = await sepIncConflictResp.json()
    expect(sepIncConflict).toMatchObject({
      code: "cart_price_changed",
      previous_total: 100_000,
      current_total: 115_000,
    })
    expect(await admissions.listCheckoutAdmissions({ cart_id: sepCart.id })).toHaveLength(0)

    // Resubmit SEP with updated quote_revision -> succeeds at 115,000 IRR
    const sepSuccessResp = await storeFetch(`/store/carts/${sepCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: sepIncConflict.quote_revision }),
    }, customer.token)
    expect(sepSuccessResp.status).toBe(200)
    const sepStarted = await sepSuccessResp.json()
    expect(sepStarted).toMatchObject({ status: "ready", result_id: expect.any(String), payment_url: expect.any(String) })
    const attempt = await admissions.retrieveCheckoutAdmission(sepStarted.result_id)
    expect(Number(attempt.amount)).toBe(115_000)

    // 5. Active SEP attempt followed by Admin edit -> refresh-pricing returns 409, retry returns existing attempt without repricing
    expect((await adminPost(`/admin/products/${itemA.productId}/variants/${itemA.variantId}`, {
      prices: [{ amount: 140_000, currency_code: "irr" }],
    })).status).toBe(200)
    const refreshWhileActive = await storeFetch(`/store/carts/${sepCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)
    expect(refreshWhileActive.status).toBe(409)

    const sepRetry = await storeFetch(`/store/carts/${sepCart.id}/sep-payment`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: "stale-ignored-on-active-attempt" }),
    }, customer.token)
    expect(sepRetry.status).toBe(200)
    expect(await sepRetry.json()).toMatchObject({ status: "ready", result_id: sepStarted.result_id })

    // Pay and reconcile -> completes order at original recorded 115,000 IRR
    const paid = await fetch(app.baseUrl + new URL(sepStarted.payment_url).pathname, { method: "POST", redirect: "manual" })
    expect(paid.status).toBe(303)
    expect((await fetch(app.baseUrl + paid.headers.get("location"), { redirect: "manual" })).status).toBe(302)
    await reconcileFixtureSep(app.container, sepStarted.result_id, new Date())
    const applied = await admissions.retrieveCheckoutAdmission(sepStarted.result_id)
    expect(applied.status).toBe("applied")
    expect(Number(applied.amount)).toBe(115_000)
    expect(await ordersFor(sepCart.id)).toHaveLength(1)

    // Completed cart: refresh-pricing returns 409, SEP/wallet retries return persisted outcome without repricing
    expect((await storeFetch(`/store/carts/${sepCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).status).toBe(409)
    for (const suffix of ["sep-payment", "complete-with-store-credit"]) {
      const retryDone = await storeFetch(`/store/carts/${sepCart.id}/${suffix}`, {
        method: "POST",
        body: JSON.stringify({}),
      }, customer.token)
      expect(retryDone.status).toBe(200)
      expect(await retryDone.json()).toMatchObject({
        checkout_outcome: { method: "sep", status: "confirmed", order_id: applied.order_id, result_id: sepStarted.result_id },
      })
    }

    // 6. Wallet checkout conflict on price change -> zero debit, then confirm with new revision -> exact 1 debit
    const walletCart = await createReadyCustomerCart(customer, [{ variantId: itemA.variantId, quantity: 1 }])
    const missingWallet = await storeFetch(`/store/carts/${walletCart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)
    expect(missingWallet.status).toBe(400)
    expect(await missingWallet.json()).toMatchObject({ code: "quote_revision_required" })

    const walletQuote1 = await (await storeFetch(`/store/carts/${walletCart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(walletQuote1.cart.total).toBe(140_000)

    expect((await adminPost(`/admin/products/${itemA.productId}/variants/${itemA.variantId}`, {
      prices: [{ amount: 120_000, currency_code: "irr" }],
    })).status).toBe(200)

    const walletConflictResp = await storeFetch(`/store/carts/${walletCart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: walletQuote1.quote_revision }),
    }, customer.token)
    expect(walletConflictResp.status).toBe(409)
    const walletConflict = await walletConflictResp.json()
    expect(walletConflict).toMatchObject({
      code: "cart_price_changed",
      previous_total: 140_000,
      current_total: 120_000,
    })
    expect(await admissions.listCheckoutAdmissions({ cart_id: walletCart.id })).toHaveLength(0)
    expect((await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")).toHaveLength(0)

    const walletOkResp = await storeFetch(`/store/carts/${walletCart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: walletConflict.quote_revision }),
    }, customer.token)
    expect(walletOkResp.status).toBe(201)
    const walletOk = await walletOkResp.json()
    expect(walletOk).toMatchObject({ success: true, order_id: expect.any(String) })
    const debits = (await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")
    expect(debits).toHaveLength(1)
    expect(Math.abs(Number(debits[0].amount))).toBe(120_000)
  })

  it("handles wallet balance crossing new total and parallel payment submissions cleanly", async () => {
    const customer = await createCustomer(100_000)
    const { productId, variantId } = await createProductWithVariant(80_000, "BalanceCross")
    const admissions = checkoutAdmissions(app.container)

    // Increase crosses balance (80k -> 120k > 100k balance)
    const cart1 = await createReadyCustomerCart(customer, [{ variantId, quantity: 1 }])
    const quote1 = await (await storeFetch(`/store/carts/${cart1.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()

    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: 120_000, currency_code: "irr" }],
    })).status).toBe(200)

    const crossUp = await storeFetch(`/store/carts/${cart1.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: quote1.quote_revision }),
    }, customer.token)
    expect(crossUp.status).toBe(409)
    const crossUpBody = await crossUp.json()
    expect(crossUpBody.current_total).toBe(120_000)

    // Resubmitting with new revision rejects insufficient balance (400) with zero debits
    const confirmInsufficient = await storeFetch(`/store/carts/${cart1.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: crossUpBody.quote_revision }),
    }, customer.token)
    expect(confirmInsufficient.status).toBe(400)
    expect((await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")).toHaveLength(0)

    // Decrease crosses back below balance (120k -> 90k <= 100k)
    expect((await adminPost(`/admin/products/${productId}/variants/${variantId}`, {
      prices: [{ amount: 90_000, currency_code: "irr" }],
    })).status).toBe(200)

    const quoteAfterDrop = await (await storeFetch(`/store/carts/${cart1.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(quoteAfterDrop.cart.total).toBe(90_000)

    // Parallel stale submits -> all 409, zero side effects
    const staleParallel = await Promise.all([
      storeFetch(`/store/carts/${cart1.id}/complete-with-store-credit`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: "stale_rev_1" }),
      }, customer.token),
      storeFetch(`/store/carts/${cart1.id}/complete-with-store-credit`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: "stale_rev_2" }),
      }, customer.token),
    ])
    expect(staleParallel.map((r) => r.status)).toEqual([409, 409])
    expect(await ordersFor(cart1.id)).toHaveLength(0)

    // Parallel valid wallet submits -> 1 order, 1 debit
    const validParallel = await Promise.all([
      storeFetch(`/store/carts/${cart1.id}/complete-with-store-credit`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: quoteAfterDrop.quote_revision }),
      }, customer.token),
      storeFetch(`/store/carts/${cart1.id}/complete-with-store-credit`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: quoteAfterDrop.quote_revision }),
      }, customer.token),
    ])
    expect(validParallel.filter((r) => r.status === 201)).toHaveLength(1)
    expect(await ordersFor(cart1.id)).toHaveLength(1)
    const debits = (await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")
    expect(debits).toHaveLength(1)
    expect(Math.abs(Number(debits[0].amount))).toBe(90_000)

    // Parallel valid SEP submits -> 1 admission & 1 fixture
    const cart2 = await createReadyCustomerCart(customer, [{ variantId, quantity: 1 }])
    const sepQuote = await (await storeFetch(`/store/carts/${cart2.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    const sepParallel = await Promise.all([
      storeFetch(`/store/carts/${cart2.id}/sep-payment`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: sepQuote.quote_revision }),
      }, customer.token),
      storeFetch(`/store/carts/${cart2.id}/sep-payment`, {
        method: "POST",
        body: JSON.stringify({ quote_revision: sepQuote.quote_revision }),
      }, customer.token),
    ])
    expect(sepParallel.map((r) => r.status)).toEqual([200, 200])
    const [sepA, sepB] = await Promise.all(sepParallel.map((r) => r.json()))
    expect(sepA).toEqual(sepB)
    expect(await admissions.listCheckoutAdmissions({ cart_id: cart2.id })).toHaveLength(1)
    expect(await admissions.listSepGatewayFixtures({ attempt_id: sepA.result_id })).toHaveLength(1)

    // Wallet top-up remains independent (works without cart quote_revision)
    const topUpResp = await storeFetch("/store/wallet/top-up/initiate", {
      method: "POST",
      body: JSON.stringify({
        amount: 100_000,
        method: "sep",
        idempotency_key: `topup-${randomUUID()}`,
      }),
    }, customer.token)
    expect(topUpResp.status).toBe(200)
  })

  it("removes stale store-credit lines, refreshes pricing, releases on revision drift, and completes once on unchanged revision", async () => {
    const customer = await createCustomer(300_000)
    const { variantId } = await createProductWithVariant(80_000, "StaleStoreCredit")
    const admissions = checkoutAdmissions(app.container)
    const cart = await createReadyCustomerCart(customer, [{ variantId, quantity: 1 }])

    // Seed a pre-existing store-credit line on the cart before wallet checkout
    await addStoreCreditsToCartWorkflow(app.container).run({
      input: { cart_id: cart.id, amount: 30_000 },
    })

    const seededCart = await loadCartForQuote(app.container, cart.id)
    expect(seededCart?.credit_lines).toHaveLength(1)
    expect(seededCart?.credit_lines?.[0]).toMatchObject({
      reference: "store-credit",
      reference_id: customer.wallet.id,
    })
    expect(Number(seededCart?.credit_lines?.[0]?.amount)).toBe(30_000)
    expect(Number(seededCart?.total)).toBe(50_000)
    expect((await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")).toHaveLength(0)

    const initialQuote = await (await storeFetch(`/store/carts/${cart.id}/refresh-pricing`, {
      method: "POST",
      body: JSON.stringify({}),
    }, customer.token)).json()
    expect(Number(initialQuote.cart.total)).toBe(50_000)
    expect(initialQuote.quote_revision).toMatch(/^cqv1_/)

    // 1st submit: stale store-credit line is deleted and cart is repriced -> revision drifts -> 409 + released attempt + zero debit/order
    const conflictResp = await storeFetch(`/store/carts/${cart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: initialQuote.quote_revision }),
    }, customer.token)
    expect(conflictResp.status).toBe(409)
    const conflictBody = await conflictResp.json()
    expect(conflictBody).toMatchObject({
      type: "conflict",
      code: "cart_price_changed",
      previous_total: 50_000,
      current_total: 80_000,
      currency_code: "irr",
      quote_revision: expect.stringMatching(/^cqv1_/),
    })
    expect(conflictBody.quote_revision).not.toBe(initialQuote.quote_revision)

    const cartAfterConflict = await loadCartForQuote(app.container, cart.id)
    expect(cartAfterConflict?.credit_lines).toHaveLength(0)
    expect(Number(cartAfterConflict?.total)).toBe(80_000)

    const admissionsAfterConflict = await admissions.listCheckoutAdmissions({ cart_id: cart.id })
    expect(admissionsAfterConflict).toHaveLength(1)
    expect(admissionsAfterConflict[0]).toMatchObject({
      status: "released",
      active: false,
    })
    expect((await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")).toHaveLength(0)
    expect(await ordersFor(cart.id)).toHaveLength(0)

    // 2nd submit with refreshed unchanged revision: proceeds once with exact 80,000 IRR
    const okResp = await storeFetch(`/store/carts/${cart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: conflictBody.quote_revision }),
    }, customer.token)
    expect(okResp.status).toBe(201)
    const okBody = await okResp.json()
    expect(okBody).toMatchObject({
      success: true,
      already_completed: false,
      order_id: expect.stringMatching(/^order_/),
    })
    const orderId = okBody.order_id as string

    expect(await ordersFor(cart.id)).toHaveLength(1)
    const debits = (await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")
    expect(debits).toHaveLength(1)
    expect(Math.abs(Number(debits[0].amount))).toBe(80_000)
    const walletStats = await customer.storeCredit.retrieveAccountStats({ account_id: customer.wallet.id })
    expect(Number(walletStats.balance)).toBe(220_000)

    const admissionsAfterSuccess = await admissions.listCheckoutAdmissions({ cart_id: cart.id })
    expect(admissionsAfterSuccess).toHaveLength(2)
    const appliedAdmission = admissionsAfterSuccess.find((entry) => entry.status === "applied")
    expect(appliedAdmission).toMatchObject({
      status: "applied",
      active: false,
      order_id: orderId,
    })
    expect(Number(appliedAdmission!.amount)).toBe(80_000)

    // Idempotent repeat does not duplicate order or debit
    const repeatResp = await storeFetch(`/store/carts/${cart.id}/complete-with-store-credit`, {
      method: "POST",
      body: JSON.stringify({ quote_revision: conflictBody.quote_revision }),
    }, customer.token)
    expect(repeatResp.status).toBe(200)
    expect(await repeatResp.json()).toMatchObject({
      success: true,
      already_completed: true,
      order_id: orderId,
    })
    expect(await ordersFor(cart.id)).toHaveLength(1)
    expect((await customer.storeCredit.listAccountTransactions({ account_id: customer.wallet.id }))
      .filter((tx) => tx.type === "debit")).toHaveLength(1)
  })
})
