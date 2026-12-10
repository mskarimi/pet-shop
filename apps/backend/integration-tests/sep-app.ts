import { createRequire } from "node:module"
import { createConnection, type AddressInfo } from "node:net"
import loadMedusa from "@medusajs/medusa/loaders/index"

const medusaRequire = createRequire(require.resolve("@medusajs/medusa/package.json"))
type ExpressApp = Parameters<typeof loadMedusa>[0]["expressApp"]

function checkTestService(url: URL, defaultPort: number) {
  return new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port || defaultPort) })
    socket.setTimeout(2_000, () => socket.destroy(new Error("Local SEP test service timed out.")))
    socket.once("error", reject)
    socket.once("connect", () => {
      socket.destroy()
      resolve()
    })
  })
}

export async function startSepTestApp() {
  const db = process.env.SEP_INTEGRATION_DATABASE_URL
  const redis = process.env.SEP_INTEGRATION_REDIS_URL
  if (!db || !redis) throw new Error("Set SEP_INTEGRATION_DATABASE_URL and SEP_INTEGRATION_REDIS_URL to dedicated local test services.")
  const dbUrl = new URL(db)
  const redisUrl = new URL(redis)
  const loopback = ["localhost", "127.0.0.1", "[::1]"]
  if (!loopback.includes(dbUrl.hostname) || dbUrl.pathname !== "/sep_integration_local" || !loopback.includes(redisUrl.hostname) || redisUrl.pathname !== "/15") {
    throw new Error("SEP integration tests require sep_integration_local and local Redis DB 15.")
  }

  await checkTestService(dbUrl, 5432)
  await checkTestService(redisUrl, 6379)

  process.env.DATABASE_URL = db
  process.env.REDIS_URL = redis
  process.env.PAYMENT_PROVIDER_MODE = "disabled"
  process.env.SEP_TEST_PROVIDER = "true"
  process.env.SEP_PROVIDER_MODE = "disabled"
  process.env.JIBIMO_API_KEY = ""
  process.env.SEP_TERMINAL_CODE = ""
  process.env.STOREFRONT_PAYMENT_RESULT_URL = "http://127.0.0.1:8000/payment-result"
  process.env.JWT_SECRET = "sep-test-jwt"
  process.env.OTP_SMS_PROVIDER = "disabled"

  const express: () => ExpressApp = medusaRequire("express")
  const loaded = await loadMedusa({ directory: process.cwd(), expressApp: express() })
  const server = await new Promise<ReturnType<ExpressApp["listen"]>>((resolve, reject) => {
    const handle = loaded.app.listen(0, "127.0.0.1", () => resolve(handle))
    handle.once("error", reject)
  })
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.BACKEND_PUBLIC_URL = baseUrl
  return {
    container: loaded.container,
    baseUrl,
    async shutdown() {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
      await loaded.shutdown()
    },
  }
}
