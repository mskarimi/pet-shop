import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { createJiti } from "jiti"
import { isCancelledError, QueryClient, QueryObserver } from "@tanstack/react-query"

const jiti = createJiti(import.meta.url, {
  alias: {
    "@lib": fileURLToPath(new URL("../src/lib", import.meta.url)),
    "@queries": fileURLToPath(new URL("../src/queries", import.meta.url)),
    "@views": fileURLToPath(new URL("../src/views", import.meta.url)),
  },
})

const { queryKeys, sessionQueryKeyGroups } = jiti("../src/queries/keys.ts")
const { ApiError } = jiti("../src/lib/api/errors.ts")
const { resolveCustomerMeBridge } = jiti(
  "../src/app/api/app/customer/me/bridge.ts",
)
const {
  classifyCustomerBridgeAuthState,
  clearSessionQueryCache,
  executeCustomerLogout,
  fetchCustomerSessionWithEpoch,
  getSessionCacheEpoch,
  isAuthenticatedCustomer,
  isCurrentSessionCacheEpoch,
  runWithSessionEpoch,
  subscribeSessionCacheEpoch,
} = jiti("../src/queries/session-cache.ts")
const { CHECKOUT_CART_FIELDS } = jiti("../src/lib/data/cart-fields.ts")
const { applyRefreshCartPricingCacheUpdate } = jiti("../src/queries/cart-cache.ts")
const {
  SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX,
  clearAllSepIdempotencyKeys,
  clearSepIdempotencyKey,
  getOrCreateSepIdempotencyKey,
  getSepIdempotencyStorageKey,
} = jiti("../src/views/wallet/utils/sep-idempotency.ts")

const createMemoryStorage = () => {
  const store = new Map()
  return {
    get length() {
      return store.size
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
    removeItem(key) {
      store.delete(key)
    },
  }
}

const createTestClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        retry: (failureCount, error) => !isCancelledError(error) && failureCount < 1,
      },
    },
  })

test("sessionQueryKeyGroups matches all session query keys and excludes public keys", () => {
  const queryClient = createTestClient()

  const sessionKeys = [
    queryKeys.customers.me,
    queryKeys.carts.current,
    queryKeys.carts.checkout,
    queryKeys.carts.shippingOptions("cart_A"),
    queryKeys.orders.list({ limit: 20, offset: 0 }),
    queryKeys.orders.detail("order_A"),
    queryKeys.orders.cancellationEligibility("order_A"),
    queryKeys.wallet.me,
    queryKeys.wallet.storeCreditAccounts,
    queryKeys.wallet.transactions({ limit: 10, offset: 0 }),
    queryKeys.wallet.topUps({ limit: 10, offset: 0 }),
    queryKeys.wallet.topUp("topup_A"),
    queryKeys.paymentResults.detail("ckad_A"),
  ]

  const publicKeys = [
    queryKeys.paymentProviders.list("reg_iran"),
    queryKeys.categories.home,
    queryKeys.categories.hierarchy,
    queryKeys.regions.iran,
    queryKeys.locations.provinces,
    queryKeys.locations.cities("THR"),
    queryKeys.products.homeNewest("reg_iran"),
    queryKeys.products.detail("simba-food", "reg_iran"),
    queryKeys.products.categoryListing({
      categoryId: "cat_dogs",
      regionId: "reg_iran",
      sortBy: "created_at",
    }),
    queryKeys.blog.homepage,
  ]

  for (const key of sessionKeys) {
    queryClient.setQueryData(key, { source: "session" })
  }
  for (const key of publicKeys) {
    queryClient.setQueryData(key, { source: "public" })
  }

  for (const group of sessionQueryKeyGroups) {
    queryClient.removeQueries({ queryKey: group })
  }

  for (const key of sessionKeys) {
    assert.equal(
      queryClient.getQueryData(key),
      undefined,
      `Expected session key ${JSON.stringify(key)} to be removed`,
    )
  }

  for (const key of publicKeys) {
    assert.deepEqual(
      queryClient.getQueryData(key),
      { source: "public" },
      `Expected public key ${JSON.stringify(key)} to be preserved`,
    )
  }
})

test("clearSessionQueryCache removes A session entries, keeps customer/cart null, preserves public data, and blocks delayed responses", async () => {
  const queryClient = createTestClient()
  let epochNotifications = 0
  const unsubscribe = subscribeSessionCacheEpoch(queryClient, () => {
    epochNotifications += 1
  })

  queryClient.setQueryData(queryKeys.customers.me, { id: "cus_A", phone: "09191111111" })
  queryClient.setQueryData(queryKeys.carts.current, { id: "cart_A", items: [{ id: "li_A" }] })
  queryClient.setQueryData(queryKeys.carts.checkout, { id: "cart_A", items: [{ id: "li_A" }] })
  queryClient.setQueryData(queryKeys.carts.shippingOptions("cart_A"), [{ id: "so_A" }])
  queryClient.setQueryData(queryKeys.orders.list({ limit: 20, offset: 0 }), {
    orders: [{ id: "order_A" }],
  })
  queryClient.setQueryData(queryKeys.orders.detail("order_A"), { order: { id: "order_A" } })
  queryClient.setQueryData(queryKeys.orders.cancellationEligibility("order_A"), {
    eligible: true,
  })
  queryClient.setQueryData(queryKeys.wallet.me, { wallet: { balance: 500_000 } })
  queryClient.setQueryData(queryKeys.wallet.transactions({ limit: 10, offset: 0 }), {
    transactions: [{ id: "tx_A" }],
  })
  queryClient.setQueryData(queryKeys.wallet.topUps({ limit: 10, offset: 0 }), {
    top_ups: [{ id: "wtu_A" }],
  })
  queryClient.setQueryData(queryKeys.wallet.topUps({ limit: 10, offset: 10 }), {
    top_ups: [{ id: "wtu_B" }],
  })
  queryClient.setQueryData(queryKeys.wallet.topUp("wtu_A"), {
    top_up: { id: "wtu_A", status: "pending" },
  })
  queryClient.setQueryData(queryKeys.paymentResults.detail("ckad_A"), {
    status: "pending",
  })
  queryClient.setQueryData(queryKeys.paymentProviders.list("reg_iran"), {
    payment_providers: [{ id: "pp_sep_sep" }],
  })
  queryClient.setQueryData(queryKeys.categories.home, [{ id: "cat_1" }])

  let releaseDelayedFetch
  const delayedFetchPromise = queryClient.fetchQuery({
    queryKey: queryKeys.orders.detail("order_delayed_A"),
    queryFn: ({ client }) =>
      runWithSessionEpoch(
        client,
        () =>
          new Promise((resolve) => {
            releaseDelayedFetch = () => resolve({ order: { id: "order_delayed_A" } })
          }),
      ),
  })

  const capturedMutationEpoch = getSessionCacheEpoch(queryClient)
  const nextEpoch = await clearSessionQueryCache(queryClient)
  unsubscribe()

  assert.equal(nextEpoch, 1)
  assert.equal(epochNotifications, 1)
  assert.equal(isCurrentSessionCacheEpoch(queryClient, capturedMutationEpoch), false)
  assert.equal(isCurrentSessionCacheEpoch(queryClient, nextEpoch), true)

  assert.equal(queryClient.getQueryData(queryKeys.customers.me), null)
  assert.equal(queryClient.getQueryData(queryKeys.carts.current), null)
  assert.equal(queryClient.getQueryData(queryKeys.carts.checkout), undefined)
  assert.equal(queryClient.getQueryData(queryKeys.carts.shippingOptions("cart_A")), undefined)
  assert.equal(queryClient.getQueryData(queryKeys.orders.list({ limit: 20, offset: 0 })), undefined)
  assert.equal(queryClient.getQueryData(queryKeys.orders.detail("order_A")), undefined)
  assert.equal(
    queryClient.getQueryData(queryKeys.orders.cancellationEligibility("order_A")),
    undefined,
  )
  assert.equal(queryClient.getQueryData(queryKeys.wallet.me), undefined)
  assert.equal(
    queryClient.getQueryData(queryKeys.wallet.transactions({ limit: 10, offset: 0 })),
    undefined,
  )
  assert.equal(
    queryClient.getQueryData(queryKeys.wallet.topUps({ limit: 10, offset: 0 })),
    undefined,
  )
  assert.equal(
    queryClient.getQueryData(queryKeys.wallet.topUps({ limit: 10, offset: 10 })),
    undefined,
  )
  assert.equal(queryClient.getQueryData(queryKeys.wallet.topUp("wtu_A")), undefined)
  assert.equal(queryClient.getQueryData(queryKeys.paymentResults.detail("ckad_A")), undefined)

  assert.deepEqual(queryClient.getQueryData(queryKeys.paymentProviders.list("reg_iran")), {
    payment_providers: [{ id: "pp_sep_sep" }],
  })
  assert.deepEqual(queryClient.getQueryData(queryKeys.categories.home), [{ id: "cat_1" }])

  releaseDelayedFetch()
  await assert.rejects(delayedFetchPromise, (err) => isCancelledError(err))
  assert.equal(queryClient.getQueryData(queryKeys.orders.detail("order_delayed_A")), undefined)
})

test("resolveCustomerMeBridge maps missing auth, upstream 200/401/5xx, timeouts, and network errors with private no-store headers", async () => {
  // Missing auth cookie -> 401 without calling upstream
  let upstreamCalls = 0
  const missingAuth = await resolveCustomerMeBridge({
    getHeaders: async () => ({}),
    retrieveMe: async () => {
      upstreamCalls += 1
      return { customer: { id: "cus_should_not_run" } }
    },
  })
  assert.equal(upstreamCalls, 0)
  assert.equal(missingAuth.status, 401)
  assert.deepEqual(missingAuth.body, { customer: null, code: "unauthenticated" })
  assert.equal(missingAuth.headers["Cache-Control"], "private, no-store")

  // Valid auth + upstream 200 -> 200 customer payload, no auth token leaked
  const valid = await resolveCustomerMeBridge({
    getHeaders: async () => ({ authorization: "Bearer secret_jwt_token" }),
    retrieveMe: async (params, config) => {
      assert.deepEqual(params, { fields: "*orders" })
      assert.equal(config?.headers?.authorization, "Bearer secret_jwt_token")
      return { customer: { id: "cus_A", first_name: "Ali" } }
    },
  })
  assert.equal(valid.status, 200)
  assert.deepEqual(valid.body, { customer: { id: "cus_A", first_name: "Ali" } })
  assert.equal(valid.headers["Cache-Control"], "private, no-store")
  assert.equal(JSON.stringify(valid.body).includes("secret_jwt_token"), false)

  // Valid auth + upstream 401 -> definitive 401 unauthenticated
  const upstream401 = await resolveCustomerMeBridge({
    getHeaders: async () => ({ authorization: "Bearer expired_jwt" }),
    retrieveMe: async () => {
      throw new ApiError("Unauthorized", { status: 401 })
    },
  })
  assert.equal(upstream401.status, 401)
  assert.deepEqual(upstream401.body, { customer: null, code: "unauthenticated" })
  assert.equal(upstream401.headers["Cache-Control"], "private, no-store")

  // Upstream 500 and 502 -> 502 upstream_unavailable (never 401)
  for (const status of [500, 502]) {
    const res = await resolveCustomerMeBridge({
      getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
      retrieveMe: async () => {
        throw new ApiError("Backend failure", { status })
      },
    })
    assert.equal(res.status, 502)
    assert.deepEqual(res.body, { customer: null, code: "upstream_unavailable" })
    assert.equal(res.headers["Cache-Control"], "private, no-store")
  }

  // Upstream 503 -> 503 upstream_unavailable (never 401)
  const upstream503 = await resolveCustomerMeBridge({
    getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
    retrieveMe: async () => {
      throw new ApiError("Service unavailable", { status: 503 })
    },
  })
  assert.equal(upstream503.status, 503)
  assert.deepEqual(upstream503.body, { customer: null, code: "upstream_unavailable" })
  assert.equal(upstream503.headers["Cache-Control"], "private, no-store")

  // Timeouts (ECONNABORTED, ETIMEDOUT, 408, 504) -> 504 upstream_timeout (never 401)
  for (const errOptions of [
    { code: "ECONNABORTED" },
    { code: "ETIMEDOUT" },
    { status: 408 },
    { status: 504 },
  ]) {
    const res = await resolveCustomerMeBridge({
      getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
      retrieveMe: async () => {
        throw new ApiError("Timeout", errOptions)
      },
    })
    assert.equal(res.status, 504)
    assert.deepEqual(res.body, { customer: null, code: "upstream_timeout" })
    assert.equal(res.headers["Cache-Control"], "private, no-store")
  }

  // Network failure (no HTTP status) -> 502 upstream_unavailable (never 401)
  const networkError = await resolveCustomerMeBridge({
    getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
    retrieveMe: async () => {
      throw new ApiError("connect ECONNREFUSED", { code: "ECONNREFUSED" })
    },
  })
  assert.equal(networkError.status, 502)
  assert.deepEqual(networkError.body, { customer: null, code: "upstream_unavailable" })
  assert.equal(networkError.headers["Cache-Control"], "private, no-store")
})

test("executeCustomerLogout + bridge consumer branches cleanly across success, valid auth failure, cleared auth failure, and bridge 5xx/timeout", async () => {
  const invokeBridgeAsConsumer = async (bridgeInput) => {
    const result = await resolveCustomerMeBridge(bridgeInput)
    if (result.status >= 400) {
      throw new ApiError(result.body.code ?? "Bridge error", {
        status: result.status,
        details: result.body,
      })
    }
    return result.body
  }

  // 1. Successful logout -> clears session cache & SEP keys
  {
    const queryClient = createTestClient()
    const storage = createMemoryStorage()
    const prevWindow = globalThis.window
    globalThis.window = { sessionStorage: storage }
    try {
      getOrCreateSepIdempotencyKey("cus_A", 100_000, storage)
      queryClient.setQueryData(queryKeys.customers.me, { id: "cus_A" })
      queryClient.setQueryData(queryKeys.carts.current, { id: "cart_A" })
      queryClient.setQueryData(queryKeys.wallet.me, { wallet: { balance: 100 } })

      const outcome = await executeCustomerLogout({
        queryClient,
        signoutFn: async () => undefined,
        checkAuthState: () =>
          classifyCustomerBridgeAuthState(() =>
            invokeBridgeAsConsumer({
              getHeaders: async () => ({}),
              retrieveMe: async () => ({ customer: { id: "cus_A" } }),
            }),
          ),
      })

      assert.deepEqual(outcome, { status: "signed_out" })
      assert.equal(queryClient.getQueryData(queryKeys.customers.me), null)
      assert.equal(queryClient.getQueryData(queryKeys.carts.current), null)
      assert.equal(queryClient.getQueryData(queryKeys.wallet.me), undefined)
      assert.equal(storage.length, 0)
    } finally {
      globalThis.window = prevWindow
    }
  }

  // 2. Logout fails while auth cookie is still valid -> preserve session, allow retry
  {
    const queryClient = createTestClient()
    const storage = createMemoryStorage()
    const prevWindow = globalThis.window
    globalThis.window = { sessionStorage: storage }
    try {
      const sepKey = getOrCreateSepIdempotencyKey("cus_A", 100_000, storage)
      queryClient.setQueryData(queryKeys.customers.me, { id: "cus_A" })
      queryClient.setQueryData(queryKeys.carts.current, { id: "cart_A" })
      queryClient.setQueryData(queryKeys.wallet.me, { wallet: { balance: 100 } })
      const epochBefore = getSessionCacheEpoch(queryClient)

      let shouldFail = true
      const checkAuthState = () =>
        classifyCustomerBridgeAuthState(() =>
          invokeBridgeAsConsumer({
            getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
            retrieveMe: async () => ({ customer: { id: "cus_A" } }),
          }),
        )

      await assert.rejects(
        executeCustomerLogout({
          queryClient,
          signoutFn: async () => {
            if (shouldFail) throw new Error("signout failed")
          },
          checkAuthState,
        }),
        /signout failed/,
      )

      assert.equal(getSessionCacheEpoch(queryClient), epochBefore)
      assert.deepEqual(queryClient.getQueryData(queryKeys.customers.me), { id: "cus_A" })
      assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), { id: "cart_A" })
      assert.deepEqual(queryClient.getQueryData(queryKeys.wallet.me), { wallet: { balance: 100 } })
      assert.equal(getOrCreateSepIdempotencyKey("cus_A", 100_000, storage), sepKey)

      // Retry succeeds cleanly
      shouldFail = false
      const retryOutcome = await executeCustomerLogout({
        queryClient,
        signoutFn: async () => undefined,
        checkAuthState,
      })
      assert.deepEqual(retryOutcome, { status: "signed_out" })
      assert.equal(queryClient.getQueryData(queryKeys.customers.me), null)
      assert.equal(queryClient.getQueryData(queryKeys.carts.current), null)
      assert.equal(storage.length, 0)
    } finally {
      globalThis.window = prevWindow
    }
  }

  // 3. Logout fails after auth was cleared (missing cookie OR upstream 401) -> converge to guest
  for (const scenario of [
    {
      name: "missing cookie",
      getHeaders: async () => ({}),
      retrieveMe: async () => ({ customer: { id: "cus_A" } }),
    },
    {
      name: "upstream 401",
      getHeaders: async () => ({ authorization: "Bearer revoked_jwt" }),
      retrieveMe: async () => {
        throw new ApiError("Unauthorized", { status: 401 })
      },
    },
  ]) {
    const queryClient = createTestClient()
    queryClient.setQueryData(queryKeys.customers.me, { id: "cus_A" })
    queryClient.setQueryData(queryKeys.carts.current, { id: "cart_A" })
    queryClient.setQueryData(queryKeys.wallet.me, { wallet: { balance: 100 } })

    const outcome = await executeCustomerLogout({
      queryClient,
      signoutFn: async () => {
        throw new Error(`backend logout rejected (${scenario.name})`)
      },
      checkAuthState: () =>
        classifyCustomerBridgeAuthState(() =>
          invokeBridgeAsConsumer({
            getHeaders: scenario.getHeaders,
            retrieveMe: scenario.retrieveMe,
          }),
        ),
    })

    assert.deepEqual(outcome, { status: "already_signed_out" })
    assert.equal(queryClient.getQueryData(queryKeys.customers.me), null)
    assert.equal(queryClient.getQueryData(queryKeys.carts.current), null)
    assert.equal(queryClient.getQueryData(queryKeys.wallet.me), undefined)
  }

  // 4. Logout fails and bridge returns 500/502/503/504 or client times out while cookie is present -> preserve session
  for (const bridgeFailure of [
    () =>
      invokeBridgeAsConsumer({
        getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
        retrieveMe: async () => {
          throw new ApiError("Upstream 500", { status: 500 })
        },
      }),
    () =>
      invokeBridgeAsConsumer({
        getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
        retrieveMe: async () => {
          throw new ApiError("Upstream 503", { status: 503 })
        },
      }),
    () =>
      invokeBridgeAsConsumer({
        getHeaders: async () => ({ authorization: "Bearer valid_jwt" }),
        retrieveMe: async () => {
          throw new ApiError("Upstream timeout", { code: "ECONNABORTED" })
        },
      }),
    async () => {
      throw new ApiError("Bridge request timed out", { code: "ECONNABORTED" })
    },
  ]) {
    const queryClient = createTestClient()
    queryClient.setQueryData(queryKeys.customers.me, { id: "cus_A" })
    queryClient.setQueryData(queryKeys.carts.current, { id: "cart_A" })
    queryClient.setQueryData(queryKeys.wallet.me, { wallet: { balance: 100 } })
    const epochBefore = getSessionCacheEpoch(queryClient)

    await assert.rejects(
      executeCustomerLogout({
        queryClient,
        signoutFn: async () => {
          throw new Error("signout network failure")
        },
        checkAuthState: () => classifyCustomerBridgeAuthState(bridgeFailure),
      }),
      /signout network failure/,
    )

    assert.equal(getSessionCacheEpoch(queryClient), epochBefore)
    assert.deepEqual(queryClient.getQueryData(queryKeys.customers.me), { id: "cus_A" })
    assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), { id: "cart_A" })
    assert.deepEqual(queryClient.getQueryData(queryKeys.wallet.me), { wallet: { balance: 100 } })
  }
})

test("SEP wallet top-up idempotency keys are customer-scoped and retry-safe", () => {
  const storage = createMemoryStorage()
  storage.setItem(
    SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX,
    JSON.stringify({ key: "legacy_unscoped", rialAmount: 100_000 }),
  )

  const keyA1 = getOrCreateSepIdempotencyKey("cus_A", 100_000, storage)
  const keyA2 = getOrCreateSepIdempotencyKey("cus_A", 100_000, storage)
  assert.equal(keyA1, keyA2)
  assert.notEqual(keyA1, "legacy_unscoped")

  const keyB1 = getOrCreateSepIdempotencyKey("cus_B", 100_000, storage)
  assert.notEqual(keyB1, keyA1)
  assert.equal(
    storage.getItem(getSepIdempotencyStorageKey("cus_A")) !== null,
    true,
  )
  assert.equal(
    storage.getItem(getSepIdempotencyStorageKey("cus_B")) !== null,
    true,
  )

  const keyADiffAmount = getOrCreateSepIdempotencyKey("cus_A", 200_000, storage)
  assert.notEqual(keyADiffAmount, keyA1)

  clearSepIdempotencyKey("cus_A", storage)
  assert.equal(storage.getItem(getSepIdempotencyStorageKey("cus_A")), null)
  assert.equal(storage.getItem(SEP_IDEMPOTENCY_STORAGE_KEY_PREFIX), null)
  assert.notEqual(storage.getItem(getSepIdempotencyStorageKey("cus_B")), null)

  clearAllSepIdempotencyKeys(storage)
  assert.equal(storage.length, 0)
})

test("abandoned payment-result and wallet top-up fetches abort and epoch listeners deactivate on clearSessionQueryCache without blocking session B", async () => {
  const queryClient = createTestClient()
  const initialEpoch = getSessionCacheEpoch(queryClient)
  let sessionActive = true
  const unsubscribe = subscribeSessionCacheEpoch(queryClient, () => {
    sessionActive = getSessionCacheEpoch(queryClient) === initialEpoch
  })

  let paymentSignalAborted = false
  let topUpSignalAborted = false

  const paymentFetch = queryClient.fetchQuery({
    queryKey: queryKeys.paymentResults.detail("ckad_A"),
    queryFn: ({ client, signal }) =>
      runWithSessionEpoch(
        client,
        () =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              paymentSignalAborted = true
              reject(new Error("aborted"))
            })
          }),
      ),
  })

  const topUpFetch = queryClient.fetchQuery({
    queryKey: queryKeys.wallet.topUp("wtu_A"),
    queryFn: ({ client, signal }) =>
      runWithSessionEpoch(
        client,
        () =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              topUpSignalAborted = true
              reject(new Error("aborted"))
            })
          }),
      ),
  })

  await clearSessionQueryCache(queryClient)
  unsubscribe()

  assert.equal(sessionActive, false)
  assert.equal(paymentSignalAborted, true)
  assert.equal(topUpSignalAborted, true)
  await assert.rejects(paymentFetch, (err) => isCancelledError(err))
  await assert.rejects(topUpFetch, (err) => isCancelledError(err))
  assert.equal(queryClient.getQueryData(queryKeys.paymentResults.detail("ckad_A")), undefined)
  assert.equal(queryClient.getQueryData(queryKeys.wallet.topUp("wtu_A")), undefined)

  // Subsequent Account B session in the same QueryClient loads cleanly without A's data.
  const bCustomer = await queryClient.fetchQuery({
    queryKey: queryKeys.customers.me,
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, async () => ({ id: "cus_B", phone: "09192222222" })),
  })
  assert.deepEqual(bCustomer, { id: "cus_B", phone: "09192222222" })
  assert.deepEqual(queryClient.getQueryData(queryKeys.customers.me), {
    id: "cus_B",
    phone: "09192222222",
  })
})

test("stale mutation epoch cannot write A data after logout, while new session B epoch writes succeed", async () => {
  const queryClient = createTestClient()
  const epochA = getSessionCacheEpoch(queryClient)

  await clearSessionQueryCache(queryClient)
  const epochB = getSessionCacheEpoch(queryClient)

  assert.equal(isCurrentSessionCacheEpoch(queryClient, epochA), false)
  assert.equal(isCurrentSessionCacheEpoch(queryClient, epochB), true)

  if (isCurrentSessionCacheEpoch(queryClient, epochA)) {
    queryClient.setQueryData(queryKeys.customers.me, { id: "cus_A" })
  }
  assert.equal(queryClient.getQueryData(queryKeys.customers.me), null)

  if (isCurrentSessionCacheEpoch(queryClient, epochB)) {
    queryClient.setQueryData(queryKeys.customers.me, { id: "cus_B" })
  }
  assert.deepEqual(queryClient.getQueryData(queryKeys.customers.me), { id: "cus_B" })
})

test("static Next.js, public catalog, and cache separation contracts hold", () => {
  const customerBridge = readFileSync(
    new URL("../src/app/api/app/customer/me/route.ts", import.meta.url),
    "utf8",
  )
  const customerBridgeResolver = readFileSync(
    new URL("../src/app/api/app/customer/me/bridge.ts", import.meta.url),
    "utf8",
  )
  assert.match(customerBridgeResolver, /"Cache-Control": "private, no-store"/)
  assert.match(customerBridge, /export const dynamic = "force-dynamic"/)
  assert.match(customerBridge, /resolveCustomerMeBridge/)

  const cookiesSource = readFileSync(
    new URL("../src/lib/data/cookies.ts", import.meta.url),
    "utf8",
  )
  assert.doesNotMatch(
    cookiesSource,
    /_medusa_cache_id|CACHE_TAGS|revalidateCacheTag|getCacheTag|getCacheOptions/,
  )
  assert.match(cookiesSource, /sameSite:\s*"strict"/)
  assert.match(cookiesSource, /httpOnly:\s*true/)
  assert.match(cookiesSource, /secure:\s*process\.env\.NODE_ENV === "production"/)

  const paymentResultPageSource = readFileSync(
    new URL("../src/app/(main)/payment-result/page.tsx", import.meta.url),
    "utf8",
  )
  assert.doesNotMatch(paymentResultPageSource, /getAuthHeaders|redirect\(/)

  const publicCatalogFiles = [
    "../src/views/home/index.tsx",
    "../src/views/category/services/index.ts",
    "../src/lib/data/products.ts",
    "../src/lib/data/variants.ts",
  ]
  for (const relativePath of publicCatalogFiles) {
    const content = readFileSync(new URL(relativePath, import.meta.url), "utf8")
    assert.doesNotMatch(
      content,
      /getStoreRequestHeaders|getAuthHeaders/,
      `Expected ${relativePath} not to forward customer auth headers`,
    )
  }

  const cartCacheSource = readFileSync(
    new URL("../src/queries/cart-cache.ts", import.meta.url),
    "utf8",
  )
  assert.match(cartCacheSource, /clearActiveCartQueryState/)
  assert.doesNotMatch(cartCacheSource, /customers\.me/)

  const strapiRevalidateSource = readFileSync(
    new URL("../src/app/api/app/strapi/revalidate/route.ts", import.meta.url),
    "utf8",
  )
  assert.match(strapiRevalidateSource, /revalidateTag\("strapi:articles"\)/)

  const navbarCacheSource = readFileSync(
    new URL("../src/lib/data/navbar-categories.ts", import.meta.url),
    "utf8",
  )
  assert.match(navbarCacheSource, /unstable_cache\(/)

  const paymentResultHookSource = readFileSync(
    new URL(
      "../src/views/payment-result/services/use-payment-result.ts",
      import.meta.url,
    ),
    "utf8",
  )
  assert.match(paymentResultHookSource, /useIsSessionActiveForId/)
  assert.match(paymentResultHookSource, /runWithSessionEpoch/)
  assert.match(paymentResultHookSource, /isAuthenticatedCustomer\(customer\)/)
  assert.match(
    paymentResultHookSource,
    /if \(\s*!isEnabled \|\|\s*!isSessionActive \|\|\s*\(requiresCustomer && !isAuthenticated\)/,
  )

  const walletHookSource = readFileSync(
    new URL("../src/queries/wallet.ts", import.meta.url),
    "utf8",
  )
  assert.match(walletHookSource, /useIsSessionActiveForId/)
  assert.match(walletHookSource, /runWithSessionEpoch/)
  assert.match(walletHookSource, /isAuthenticatedCustomer\(customer\)/)
  assert.match(
    walletHookSource,
    /if \(!isEnabled \|\| !isSessionActive \|\| !isAuthenticated\)/,
  )

  for (const callerPath of [
    "../src/modules/account/components/account-nav/index.tsx",
    "../src/modules/layout/components/header-account/user-account-popover.tsx",
  ]) {
    const callerSource = readFileSync(new URL(callerPath, import.meta.url), "utf8")
    assert.match(callerSource, /already_signed_out/)
    assert.match(callerSource, /window\.location\.replace\("\/account"\)/)
    assert.match(callerSource, /router\.replace\("\/account"\)/)
  }
})

test("regular cart pricing refresh invalidates fresh unmounted checkout cache, refetches mounted checkout cache, and preserves session/cancellation safeguards", async () => {
  const queryClient = createTestClient()
  const checkoutFields = CHECKOUT_CART_FIELDS

  const initialCheckoutCart = {
    id: "cart_01",
    total: 100_000,
    items: [
      {
        id: "li_01",
        quantity: 1,
        unit_price: 100_000,
        subtotal: 100_000,
        original_subtotal: 100_000,
        tax_total: 0,
        original_tax_total: 0,
        discount_total: 0,
        discount_tax_total: 0,
      },
    ],
  }
  const regularRefreshedCart = {
    id: "cart_01",
    total: 80_000,
    items: [
      {
        id: "li_01",
        quantity: 1,
        unit_price: 80_000,
        total: 80_000,
      },
    ],
  }
  const freshCheckoutCart = {
    id: "cart_01",
    total: 80_000,
    items: [
      {
        id: "li_01",
        quantity: 1,
        unit_price: 100_000,
        subtotal: 100_000,
        original_subtotal: 100_000,
        tax_total: 0,
        original_tax_total: 0,
        discount_total: 20_000,
        discount_tax_total: 0,
      },
    ],
  }

  let checkoutFetches = []
  const checkoutQueryOptions = {
    queryKey: queryKeys.carts.checkout,
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, async () => {
        checkoutFetches.push(checkoutFields)
        return checkoutFetches.length === 1 ? initialCheckoutCart : freshCheckoutCart
      }),
  }

  // 1. Visit checkout so carts.checkout is cached and fresh within staleTime (60s)
  await queryClient.fetchQuery(checkoutQueryOptions)
  assert.equal(checkoutFetches.length, 1)
  assert.equal(queryClient.getQueryState(queryKeys.carts.checkout)?.isInvalidated, false)

  // 2. Return to /cart (checkout unmounted) and run regular cart refresh without checkout fields
  const epoch = getSessionCacheEpoch(queryClient)
  await applyRefreshCartPricingCacheUpdate({
    queryClient,
    sessionEpoch: epoch,
    result: {
      ok: true,
      cart: regularRefreshedCart,
      quote_revision: "cqv1_regular",
      price_changed: true,
    },
  })

  // carts.current gets the regular cart; carts.checkout is marked stale without populating regular fields or fetching while unmounted
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.current), regularRefreshedCart)
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), initialCheckoutCart)
  assert.equal(checkoutFetches.length, 1)
  assert.equal(queryClient.getQueryState(queryKeys.carts.checkout)?.isInvalidated, true)

  // 3. Reopen checkout while still within staleTime -> observer immediately fetches fresh checkout data with checkout fields
  const mountPromise = new Promise((resolve) => {
    const observer = new QueryObserver(queryClient, checkoutQueryOptions)
    const unsubscribe = observer.subscribe((result) => {
      if (result.data?.total === 80_000 && !result.isFetching) {
        unsubscribe()
        observer.destroy()
        resolve(result.data)
      }
    })
  })
  const mountedData = await mountPromise
  assert.equal(checkoutFetches.length, 2)
  assert.deepEqual(mountedData, freshCheckoutCart)

  // 4. Already-mounted checkout query refetches on regular refresh without storing regular cart fields
  const mountedObserver = new QueryObserver(queryClient, {
    queryKey: queryKeys.carts.checkout,
    queryFn: ({ client }) =>
      runWithSessionEpoch(client, async () => {
        checkoutFetches.push(checkoutFields)
        return {
          ...freshCheckoutCart,
          total: 70_000,
        }
      }),
  })
  const unsubscribeMounted = mountedObserver.subscribe(() => {})
  await applyRefreshCartPricingCacheUpdate({
    queryClient,
    sessionEpoch: epoch,
    result: {
      ok: true,
      cart: { ...regularRefreshedCart, total: 70_000 },
      quote_revision: "cqv1_regular_2",
      price_changed: true,
    },
  })
  assert.equal(checkoutFetches.length, 3)
  assert.equal(queryClient.getQueryData(queryKeys.carts.checkout)?.total, 70_000)
  assert.equal(queryClient.getQueryData(queryKeys.carts.checkout)?.items[0]?.discount_total, 20_000)
  unsubscribeMounted()
  mountedObserver.destroy()

  // 5. Checkout-scoped refresh (with full checkout fields) writes directly to carts.checkout
  const directCheckoutCart = {
    ...freshCheckoutCart,
    total: 65_000,
  }
  await applyRefreshCartPricingCacheUpdate({
    queryClient,
    sessionEpoch: epoch,
    fields: checkoutFields,
    result: {
      ok: true,
      cart: directCheckoutCart,
      quote_revision: "cqv1_checkout",
      price_changed: true,
    },
  })
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), directCheckoutCart)
  assert.equal(checkoutFetches.length, 3)

  // 6. In-flight pre-refresh checkout fetch is cancelled before invalidation
  let resolveInFlightCheckout
  const inFlightStarted = new Promise((notifyStarted) => {
    const originalFetch = queryClient.fetchQuery({
      queryKey: queryKeys.carts.checkout,
      staleTime: 0,
      queryFn: () =>
        new Promise((resolve) => {
          resolveInFlightCheckout = resolve
          notifyStarted()
        }),
    })
    void originalFetch
  })
  const inFlightPromise = queryClient
    .getQueryCache()
    .find({ queryKey: queryKeys.carts.checkout })
    ?.promise?.catch((error) => error)
  await inFlightStarted

  await applyRefreshCartPricingCacheUpdate({
    queryClient,
    sessionEpoch: epoch,
    result: {
      ok: true,
      cart: { ...regularRefreshedCart, total: 60_000 },
      quote_revision: "cqv1_cancel_test",
      price_changed: true,
    },
  })
  resolveInFlightCheckout({ ...freshCheckoutCart, total: 999_999 })
  const cancelledOutcome = await inFlightPromise
  assert.equal(isCancelledError(cancelledOutcome), true)
  assert.equal(queryClient.getQueryData(queryKeys.carts.checkout)?.total, 65_000)
  assert.equal(queryClient.getQueryState(queryKeys.carts.checkout)?.isInvalidated, true)

  // 7. Stale session epoch cannot overwrite carts.current or invalidate carts.checkout
  await clearSessionQueryCache(queryClient)
  queryClient.setQueryData(queryKeys.carts.checkout, { id: "cart_B", total: 50_000 })
  await applyRefreshCartPricingCacheUpdate({
    queryClient,
    sessionEpoch: epoch,
    result: {
      ok: true,
      cart: regularRefreshedCart,
      quote_revision: "cqv1_stale_epoch",
      price_changed: true,
    },
  })
  assert.equal(queryClient.getQueryData(queryKeys.carts.current), null)
  assert.deepEqual(queryClient.getQueryData(queryKeys.carts.checkout), {
    id: "cart_B",
    total: 50_000,
  })
  assert.equal(queryClient.getQueryState(queryKeys.carts.checkout)?.isInvalidated, false)
})

test("isAuthenticatedCustomer rejects null, undefined, and malformed objects without a customer ID", () => {
  assert.equal(isAuthenticatedCustomer(undefined), false)
  assert.equal(isAuthenticatedCustomer(null), false)
  assert.equal(isAuthenticatedCustomer({}), false)
  assert.equal(isAuthenticatedCustomer({ id: "" }), false)
  assert.equal(isAuthenticatedCustomer({ id: null }), false)
  assert.equal(isAuthenticatedCustomer({ id: "cus_A" }), true)
})

test("fetchCustomerSessionWithEpoch distinguishes 200, 401, transient failures, and logout epoch cancellation", async () => {
  // 1. Valid 200 response resolves customer
  {
    const queryClient = createTestClient()
    const customer = await queryClient.fetchQuery({
      queryKey: queryKeys.customers.me,
      retry: false,
      queryFn: ({ client, signal }) =>
        fetchCustomerSessionWithEpoch({
          queryClient: client,
          signal,
          retrieveMeFromBridge: async () => ({
            customer: { id: "cus_A", first_name: "Ali" },
          }),
        }),
    })
    assert.deepEqual(customer, { id: "cus_A", first_name: "Ali" })
  }

  // 2. Definitive 401 resolves null (guest/expired)
  {
    const queryClient = createTestClient()
    const customer = await queryClient.fetchQuery({
      queryKey: queryKeys.customers.me,
      retry: false,
      queryFn: ({ client, signal }) =>
        fetchCustomerSessionWithEpoch({
          queryClient: client,
          signal,
          retrieveMeFromBridge: async () => {
            throw new ApiError("Unauthenticated", { status: 401 })
          },
        }),
    })
    assert.equal(customer, null)
  }

  // 3. Transient 502/503/504/network/timeout/malformed failures reject (never coerced to null)
  for (const failure of [
    () => {
      throw new ApiError("Bad gateway", { status: 502 })
    },
    () => {
      throw new ApiError("Service unavailable", { status: 503 })
    },
    () => {
      throw new ApiError("Gateway timeout", { status: 504 })
    },
    () => {
      throw new ApiError("Client timeout", { code: "ECONNABORTED" })
    },
    () => ({ customer: null }),
    () => ({ customer: { id: "" } }),
  ]) {
    const queryClient = createTestClient()
    await assert.rejects(
      queryClient.fetchQuery({
        queryKey: queryKeys.customers.me,
        retry: false,
        queryFn: ({ client, signal }) =>
          fetchCustomerSessionWithEpoch({
            queryClient: client,
            signal,
            retrieveMeFromBridge: async () => failure(),
          }),
      }),
    )
    assert.equal(queryClient.getQueryData(queryKeys.customers.me), undefined)
  }

  // 4. Logout during in-flight 200 or 503 cancels stale completion and keeps customers.me === null
  for (const outcome of ["resolve_200", "reject_503"]) {
    const queryClient = createTestClient()
    let finishBridge
    const bridgePromise = queryClient.fetchQuery({
      queryKey: queryKeys.customers.me,
      retry: false,
      queryFn: ({ client, signal }) =>
        fetchCustomerSessionWithEpoch({
          queryClient: client,
          signal,
          retrieveMeFromBridge: () =>
            new Promise((resolve, reject) => {
              finishBridge = () => {
                if (outcome === "resolve_200") {
                  resolve({ customer: { id: "cus_A" } })
                } else {
                  reject(new ApiError("Upstream 503", { status: 503 }))
                }
              }
            }),
        }),
    })

    await clearSessionQueryCache(queryClient)
    finishBridge()
    await assert.rejects(bridgePromise, (err) => isCancelledError(err))
    assert.equal(queryClient.getQueryData(queryKeys.customers.me), null)
  }
})
