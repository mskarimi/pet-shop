import type { Logger } from "@medusajs/framework/types"

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>
}

type DevSmsProviderOptions = {
  logger?: Logger
  debugLog: boolean
  nodeEnv: string
}

export class DevSmsProvider implements SmsProvider {
  private readonly logger?: Logger
  private readonly debugLog: boolean
  private readonly nodeEnv: string

  constructor({ logger, debugLog, nodeEnv }: DevSmsProviderOptions) {
    this.logger = logger
    this.debugLog = debugLog
    this.nodeEnv = nodeEnv
  }

  async sendOtp(phone: string, code: string): Promise<void> {
    if (this.debugLog && this.nodeEnv !== "production") {
      this.logger?.info(`[otp-auth] Development OTP for ${phone}: ${code}`)
    }
  }
}

export const createSmsProvider = (options: DevSmsProviderOptions): SmsProvider => {
  const provider = process.env.SMS_PROVIDER || "dev"

  if (provider === "disabled") {
    return { sendOtp: async () => undefined }
  }
  if (provider !== "dev" || options.nodeEnv === "production") {
    throw new Error(`Unsupported SMS_PROVIDER "${provider}". Add a SmsProvider implementation before enabling it.`)
  }

  return new DevSmsProvider(options)
}
