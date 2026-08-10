export type KavenegarLookupInput = {
  receptor: string
  token: string
  template: string
}

export type OtpDeliveryFailureKind =
  | "configuration"
  | "network"
  | "timeout"
  | "authentication"
  | "invalid_request"
  | "template"
  | "service"
  | "malformed_response"

export class OtpDeliveryError extends Error {
  readonly kind: OtpDeliveryFailureKind
  readonly provider: "kavenegar"
  readonly providerStatus?: number

  constructor(kind: OtpDeliveryFailureKind, providerStatus?: number) {
    super("OTP delivery provider failed")
    this.name = "OtpDeliveryError"
    this.kind = kind
    this.provider = "kavenegar"
    this.providerStatus = providerStatus
  }
}

type Fetch = typeof fetch

type KavenegarClientOptions = {
  apiKey: string
  timeoutMs: number
  fetch?: Fetch
}

type KavenegarResponse = {
  return: {
    status: number
    message?: string
  }
  entries: Array<Record<string, unknown>>
}

const isKavenegarResponse = (value: unknown): value is KavenegarResponse => {
  if (!value || typeof value !== "object" || !("return" in value) || !("entries" in value)) {
    return false
  }

  const result = value.return
  const entries = value.entries
  return Boolean(
    result &&
      typeof result === "object" &&
      "status" in result &&
      typeof result.status === "number" &&
      Array.isArray(entries) &&
      entries.length > 0 &&
      entries.every((entry) => typeof entry === "object" && entry !== null && !Array.isArray(entry))
  )
}

const classifyHttpFailure = (status: number): OtpDeliveryFailureKind => {
  if (status === 401 || status === 403) return "authentication"
  if (status === 400) return "invalid_request"
  if (status === 404 || status === 422) return "template"
  return "service"
}

const classifyProviderFailure = (status: number): OtpDeliveryFailureKind => {
  if (status === 401 || status === 403) return "authentication"
  if (status === 400) return "invalid_request"
  if (status === 404 || status === 422) return "template"
  return "service"
}

export class KavenegarClient {
  private readonly apiKey: string
  private readonly timeoutMs: number
  private readonly fetch: Fetch

  constructor({ apiKey, timeoutMs, fetch: fetchImplementation }: KavenegarClientOptions) {
    this.apiKey = apiKey
    this.timeoutMs = timeoutMs
    this.fetch = fetchImplementation ?? fetch
  }

  async verifyLookup(input: KavenegarLookupInput): Promise<void> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      // This URL contains the Kavenegar API key. Never include it in errors or logs.
      const response = await this.fetch(`https://api.kavenegar.com/v1/${this.apiKey}/verify/lookup.json`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          receptor: input.receptor,
          token: input.token,
          template: input.template,
        }).toString(),
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new OtpDeliveryError(classifyHttpFailure(response.status), response.status)
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        if (controller.signal.aborted) {
          throw new OtpDeliveryError("timeout")
        }
        throw new OtpDeliveryError("malformed_response", response.status)
      }

      if (!isKavenegarResponse(payload)) {
        throw new OtpDeliveryError("malformed_response", response.status)
      }

      if (payload.return.status !== 200) {
        throw new OtpDeliveryError(classifyProviderFailure(payload.return.status), payload.return.status)
      }
    } catch (error) {
      if (error instanceof OtpDeliveryError) {
        throw error
      }
      if (controller.signal.aborted) {
        throw new OtpDeliveryError("timeout")
      }
      throw new OtpDeliveryError("network")
    } finally {
      clearTimeout(timeout)
    }
  }
}
