import type { Logger } from "@medusajs/framework/types"

import { KavenegarClient } from "./kavenegar-client"

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>
}

type ProviderOptions = {
  logger?: Logger
  debugLog: boolean
  nodeEnv: string
}

type KavenegarProviderOptions = {
  apiKey: string
  template: string
  timeoutMs: number
  fetch?: typeof fetch
}

const MAX_REQUEST_TIMEOUT_MS = 2_147_483_647

export const maskPhone = (phone: string): string => phone.length <= 5 ? "***" : `${phone.slice(0, 4)}***${phone.slice(-3)}`

// The OTP domain owns the canonical E.164-ish `+989…` identity. Kavenegar's
// Lookup documentation uses Iranian domestic receptors, so the provider adapts
// only the transport value and never changes persisted/customer identity.
export const toKavenegarReceptor = (phone: string): string => {
  return phone.startsWith("+989") ? `0${phone.slice(3)}` : phone
}

export class DevSmsProvider implements SmsProvider {
  constructor(private readonly options: ProviderOptions) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    if (this.options.debugLog && this.options.nodeEnv !== "production") {
      this.options.logger?.info(`[otp-auth] Development OTP for ${phone}: ${code}`)
    }
  }
}

export class KavenegarOtpDeliveryProvider implements SmsProvider {
  private readonly client: KavenegarClient
  private readonly template: string

  constructor({ apiKey, template, timeoutMs, fetch }: KavenegarProviderOptions) {
    this.template = template
    this.client = new KavenegarClient({ apiKey, timeoutMs, fetch })
  }

  async sendOtp(phone: string, code: string): Promise<void> {
    await this.client.verifyLookup({ receptor: toKavenegarReceptor(phone), token: code, template: this.template })
  }
}

const readKavenegarTimeout = (): number => {
  const raw = process.env.KAVENEGAR_REQUEST_TIMEOUT_MS || "5000"
  const timeoutMs = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_REQUEST_TIMEOUT_MS) {
    throw new Error(`KAVENEGAR_REQUEST_TIMEOUT_MS must be a positive integer no greater than ${MAX_REQUEST_TIMEOUT_MS}`)
  }
  return timeoutMs
}

export const createSmsProvider = (options: ProviderOptions): SmsProvider => {
  const provider = process.env.SMS_PROVIDER || "dev"
  if (provider === "disabled") {
    if (options.nodeEnv === "production") throw new Error("SMS_PROVIDER=disabled is not allowed in production")
    return { sendOtp: async () => undefined }
  }
  if (provider === "dev") {
    if (options.nodeEnv === "production") throw new Error("SMS_PROVIDER=dev is not allowed in production")
    return new DevSmsProvider(options)
  }
  if (provider === "kavenegar") {
    const apiKey = process.env.KAVENEGAR_API_KEY?.trim()
    const template = process.env.KAVENEGAR_OTP_TEMPLATE?.trim()
    if (!apiKey || !template) throw new Error("KAVENEGAR_API_KEY and KAVENEGAR_OTP_TEMPLATE are required when SMS_PROVIDER=kavenegar")
    return new KavenegarOtpDeliveryProvider({ apiKey, template, timeoutMs: readKavenegarTimeout() })
  }
  throw new Error(`Unsupported SMS_PROVIDER "${provider}"`)
}
