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

const FIXTURE_ENV_KEYS = [
  "DATABASE_URL",
  "REDIS_URL",
  "PAYMENT_PROVIDER_MODE",
  "JIBIMO_PROVIDER_MODE",
  "SEP_TEST_PROVIDER",
  "SEP_PROVIDER_MODE",
  "JIBIMO_API_KEY",
  "SEP_TERMINAL_CODE",
  "STOREFRONT_PUBLIC_ORIGIN",
  "STOREFRONT_PAYMENT_RESULT_URL",
  "JWT_SECRET",
  "SMS_PROVIDER",
  "KAVENEGAR_API_KEY",
  "BACKEND_PUBLIC_URL",
] as const

export function applySepFixtureEnv(db: string, redis: string): () => void {
  const previous = new Map<string, string | undefined>()
  for (const key of FIXTURE_ENV_KEYS) {
    previous.set(key, process.env[key])
  }

  process.env.DATABASE_URL = db
  process.env.REDIS_URL = redis
  process.env.PAYMENT_PROVIDER_MODE = "disabled"
  delete process.env.JIBIMO_PROVIDER_MODE
  process.env.SEP_TEST_PROVIDER = "true"
  process.env.SEP_PROVIDER_MODE = "disabled"
  process.env.JIBIMO_API_KEY = ""
  process.env.SEP_TERMINAL_CODE = ""
  process.env.STOREFRONT_PUBLIC_ORIGIN = "http://127.0.0.1:8000"
  delete process.env.STOREFRONT_PAYMENT_RESULT_URL
  process.env.JWT_SECRET = "sep-test-jwt"
  process.env.SMS_PROVIDER = "disabled"
  process.env.KAVENEGAR_API_KEY = ""

  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

export async function startSepTestApp(configureApp?: (app: ExpressApp) => void) {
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

  const restoreEnv = applySepFixtureEnv(db, redis)

  try {
    const express: () => ExpressApp = medusaRequire("express")
    const expressApp = express()
    configureApp?.(expressApp)
    const loaded = await loadMedusa({ directory: process.cwd(), expressApp })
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
        try {
          await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
          await loaded.shutdown()
        } finally {
          restoreEnv()
        }
      },
    }
  } catch (error) {
    restoreEnv()
    throw error
  }
}
