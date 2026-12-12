const origin = "https://api.jibimo.com"
const timeoutMs = 5_000
export const STOREFRONT_PAYMENT_RESULT_PATH = "/payment-result"
export const SEP_TRANSACTION_ID = /^[A-Za-z0-9_+=-]{1,128}$/
export const validJibimoAmount = (amount: number) =>
  Number.isSafeInteger(amount) && amount >= 10_000 && amount <= 1_000_000_000

export function liveSepEnabled() {
  return process.env.NODE_ENV !== "test" && process.env.SEP_PROVIDER_MODE === "real"
}

export function validateStorefrontPublicOrigin(
  rawOrigin: string | undefined,
  options?: { allowTestLoopbackHttp?: boolean },
): string {
  let url: URL
  try {
    url = new URL((rawOrigin ?? "").trim())
  } catch {
    throw new Error("Invalid STOREFRONT_PUBLIC_ORIGIN")
  }
  const nodeEnv = process.env.NODE_ENV
  const allowLoopbackHttp =
    nodeEnv === "development" || (options?.allowTestLoopbackHttp === true && nodeEnv === "test")
  const localHttp = allowLoopbackHttp &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password ||
    url.pathname !== "/" || url.href !== url.origin + "/") {
    throw new Error("Invalid STOREFRONT_PUBLIC_ORIGIN")
  }
  return url.origin
}

export function requireSepStorefrontOrigin() {
  return validateStorefrontPublicOrigin(process.env.STOREFRONT_PUBLIC_ORIGIN)
}

export function liveSepCredentials() {
  const apiKey = process.env.JIBIMO_API_KEY?.trim()
  const terminal = process.env.SEP_TERMINAL_CODE?.trim()
  const origin = requireSepStorefrontOrigin()
  if (!apiKey || !/^[\x21-\x7E]+$/.test(apiKey)) throw new Error("Invalid JIBIMO_API_KEY")
  if (!terminal || !/^[1-9]\d*$/.test(terminal) || !Number.isSafeInteger(Number(terminal))) {
    throw new Error("Invalid SEP_TERMINAL_CODE")
  }
  return { apiKey, terminal, origin }
}

export function liveSepConfig() {
  const { apiKey, terminal, origin } = liveSepCredentials()
  const returnUrl = new URL("/api/commerce/payment/gateways/sep/callback", origin)
  return { apiKey, terminal, returnUrl: returnUrl.href }
}

export function liveSepWalletTopUpConfig() {
  const { apiKey, terminal, origin } = liveSepCredentials()
  const returnUrl = new URL("/api/commerce/payment/wallet/sep/callback", origin)
  return { apiKey, terminal, returnUrl: returnUrl.href }
}

type Config = ReturnType<typeof liveSepConfig>
export type GatewayEvidence = {
  trx: string
  amount: number
  status: number
  state: number
  terminal: string | null
  bank_tracking_code?: string | null
}

export type SepFailureCategory = "timeout" | "connection" | "temporary_outage" | "authentication" | "invalid_response" | "unknown"

type JibimoErrors = string[] | Record<string, string | string[]>

export class SepGatewayError extends Error {
  constructor(
    readonly outcome: "rejected" | "unknown",
    readonly status?: number,
    readonly category: SepFailureCategory = "invalid_response",
    readonly requestNotSent = false,
    readonly errors?: JibimoErrors,
  ) {
    super("SEP gateway request failed")
  }
}

async function readJibimoErrors(response: Response, apiKey: string): Promise<JibimoErrors | undefined> {
  const body: unknown = await response.json().catch(() => undefined)
  if (!body || typeof body !== "object" || !("errors" in body)) return

  const sanitize = (message: string) => message.split(apiKey).join("[REDACTED]")
    .replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500)
  const messages = (value: unknown[]) => value.slice(0, 10)
    .filter((entry): entry is string => typeof entry === "string")
    .map(sanitize).filter(Boolean)

  const { errors } = body
  if (Array.isArray(errors)) {
    const list = messages(errors)
    return list.length ? list : undefined
  }
  if (!errors || typeof errors !== "object") return

  const fields: [string, string | string[]][] = []
  for (const [field, value] of Object.entries(errors).slice(0, 10)) {
    if (!/^[a-zA-Z0-9_.-]{1,60}$/.test(field) || field.includes(apiKey)) continue
    const detail = typeof value === "string" ? sanitize(value) : Array.isArray(value) ? messages(value) : []
    if (detail.length) fields.push([field, detail])
  }
  return fields.length ? Object.fromEntries(fields) : undefined
}

function identifier(value: unknown) {
  if (typeof value === "string") return value
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value)
  throw new SepGatewayError("unknown")
}

export function jibimoClient(config: Config, transport: typeof fetch = fetch) {
  async function call(path: string, body?: Record<string, unknown>, timeout = timeoutMs) {
    const signal = AbortSignal.timeout(timeout)
    let responseStatus: number | undefined
    try {
      const response = await transport(origin + path, {
        method: body ? "POST" : "GET",
        headers: { "X-API-KEY": config.apiKey, Accept: "application/json", "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal,
      })
      responseStatus = response.status
      if (response.status !== 200) {
        const authentication = [401, 403].includes(response.status)
        const rejected = path === "/v2/ipg/request" && authentication
        const category = authentication ? "authentication" : response.status === 503 ? "temporary_outage" : "invalid_response"
        const errors = path === "/v2/ipg/request" ? await readJibimoErrors(response, config.apiKey) : undefined
        throw new SepGatewayError(rejected ? "rejected" : "unknown", response.status, category, false, errors)
      }
      const data: unknown = await response.json()
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new SepGatewayError("unknown", response.status)
      return data as Record<string, unknown>
    } catch (error) {
      if (error instanceof SepGatewayError) throw error
      if (signal.aborted || (error instanceof Error && error.name === "TimeoutError")) {
        throw new SepGatewayError("unknown", responseStatus, "timeout")
      }
      if (error instanceof SyntaxError) throw new SepGatewayError("unknown", responseStatus, "invalid_response")
      const cause = error instanceof Error && "cause" in error ? error.cause : null
      const code = cause && typeof cause === "object" && "code" in cause ? cause.code : null
      // DNS failures and errors establishing the connection occur before the POST is sent.
      const requestNotSent = responseStatus === undefined &&
        (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ECONNREFUSED" || code === "UND_ERR_CONNECT_TIMEOUT")
      if (typeof code === "string" && [
        "ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_SOCKET",
      ].includes(code)) throw new SepGatewayError("unknown", responseStatus, "connection", requestNotSent)
      if (code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT") {
        throw new SepGatewayError("unknown", responseStatus, "timeout", requestNotSent)
      }
      throw new SepGatewayError("unknown", responseStatus, "unknown")
    }
  }

  async function evidence(trx: string, verify: boolean, timeout = timeoutMs): Promise<GatewayEvidence> {
    if (!SEP_TRANSACTION_ID.test(trx)) throw new SepGatewayError("rejected")
    const data = verify ? await call("/v2/ipg/verify", { trx }) : await call(`/v2/ipg/trx/${encodeURIComponent(trx)}`, undefined, timeout)
    const returnedTrx = identifier(data.tracking_id)
    const terminal = data.terminal_code == null ? null : identifier(data.terminal_code)
    if (
      !SEP_TRANSACTION_ID.test(returnedTrx) || typeof data.amount !== "number" || !validJibimoAmount(data.amount) ||
      (data.status !== 0 && data.status !== 1) || typeof data.state_code !== "number" ||
      ![0, -3, -4, -6, -7, 99, 100, 101, 102].includes(data.state_code) ||
      (terminal !== null && !/^[1-9]\d{0,31}$/.test(terminal))
    ) throw new SepGatewayError("unknown")
    return { trx: returnedTrx, amount: data.amount, status: data.status, state: data.state_code, terminal }
  }

  return {
    async request(amount: number) {
      if (!validJibimoAmount(amount)) throw new SepGatewayError("rejected")
      const data = await call("/v2/ipg/request", {
        amount, terminal_code: Number(config.terminal), return_url: config.returnUrl,
        redirect_method: "GET", customer_pays_wage: false,
      })
      const trx = identifier(data.trx)
      if (!SEP_TRANSACTION_ID.test(trx) || typeof data.link !== "string" ||
        (data.amount !== undefined && data.amount !== amount) ||
        (data.original_amount !== undefined && data.original_amount !== amount) ||
        (data.wage !== undefined && data.wage !== 0)) throw new SepGatewayError("unknown")
      try {
        const link = new URL(data.link)
        if (link.origin !== origin || link.username || link.password || link.search || link.hash ||
          !/^\/v2\/ipg\/redirect\/[A-Za-z0-9_+=-]+$/.test(link.pathname)) throw new Error()
        return { trx, link: link.href }
      } catch {
        throw new SepGatewayError("unknown")
      }
    },
    inquire: (trx: string, timeout?: number) => evidence(trx, false, timeout),
    verify: (trx: string) => evidence(trx, true),
  }
}
