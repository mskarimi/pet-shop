import crypto from "node:crypto"

import {
  ContainerRegistrationKeys,
  MedusaService,
  Modules,
  generateJwtToken,
} from "@medusajs/framework/utils"
import type {
  AuthIdentityDTO,
  CustomerDTO,
  FilterableCustomerProps,
  IAuthModuleService,
  ICustomerModuleService,
  Logger,
  ModuleOptions,
} from "@medusajs/framework/types"

import OtpChallenge from "./models/otp-challenge"
import { OtpAuthError } from "./errors"
import { normalizeIranianMobilePhone } from "./phone"
import { createSmsProvider, maskPhone, type SmsProvider } from "./providers/sms-provider"
import { OtpDeliveryError } from "./providers/kavenegar-client"
import type { OtpChallengeDTO, RequestOtpInput, VerifyOtpInput, VerifyOtpResult } from "./types"

type Dependencies = {
  [Modules.AUTH]: IAuthModuleService
  [Modules.CUSTOMER]: ICustomerModuleService
  [Modules.LOCKING]: {
    execute<T>(keys: string | string[], job: () => Promise<T>, options?: { timeout?: number }): Promise<T>
  }
  [ContainerRegistrationKeys.CONFIG_MODULE]: {
    projectConfig: {
      http: {
        jwtSecret: string
        jwtExpiresIn?: string | number
        jwtOptions?: Record<string, unknown>
      }
    }
  }
  [ContainerRegistrationKeys.LOGGER]?: Logger
  otpChallengeRepository: OtpChallengeRepository
}

type OtpChallengeRepository = {
  entity: unknown
  getActiveManager(): {
    nativeUpdate(
      entity: unknown,
      where: {
        id: string
        consumed_at: null
        expires_at: { $gt: Date }
        attempts: { $lt: number }
      },
      data: { consumed_at: Date }
    ): Promise<number>
    getConnection?(): {
      execute(query: string, params: unknown[]): Promise<Array<{ count: string | number }>>
    }
  }
}

type OtpConfig = {
  ttlSeconds: number
  maxAttempts: number
  requestCooldownSeconds: number
  requestWindowSeconds: number
  maxRequestsPerPhone: number
  maxRequestsPerIp: number
  verifyWindowSeconds: number
  maxVerifyAttemptsPerIp: number
  debugLog: boolean
  debugUseFixedCode: boolean
  debugFixedCode?: string
  hashSecret: string
  nodeEnv: string
  smsProvider: string
  smsDisabled: boolean
}

type ListConfig<T> = {
  order?: Record<string, "ASC" | "DESC">
  take?: number
  select?: (keyof T)[]
  relations?: string[]
}

const OTP_PROVIDER = "otp"

const readPositiveInteger = (key: string, defaultValue: number): number => {
  const value = process.env[key]

  if (!value) {
    return defaultValue
  }

  const parsed = Number.parseInt(value, 10)

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return defaultValue
  }

  return parsed
}

const toDate = (value: Date | string): Date => (value instanceof Date ? value : new Date(value))

const isOtpChallengeUniqueViolation = (error: unknown): boolean => {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "23505")
}

export const claimOtpChallenge = async (
  repository: OtpChallengeRepository,
  id: string,
  maxAttempts: number,
  consumedAt = new Date(),
  now = new Date()
): Promise<boolean> => {
  const affected = await repository.getActiveManager().nativeUpdate(
    repository.entity,
    {
      id,
      consumed_at: null,
      expires_at: { $gt: now },
      attempts: { $lt: maxAttempts },
    },
    { consumed_at: consumedAt }
  )

  return affected === 1
}

class OtpAuthService extends MedusaService({ OtpChallenge }) {
  private readonly authService: IAuthModuleService
  private readonly customerService: ICustomerModuleService
  private readonly locking: Dependencies[typeof Modules.LOCKING]
  private readonly logger?: Logger
  private readonly otpChallengeRepository: OtpChallengeRepository
  private readonly smsProvider: SmsProvider
  private readonly config: OtpConfig
  private readonly jwtConfig: Dependencies[typeof ContainerRegistrationKeys.CONFIG_MODULE]["projectConfig"]["http"]

  constructor(dependencies: Dependencies, options?: ModuleOptions) {
    super(dependencies, options)

    this.authService = dependencies[Modules.AUTH]
    this.customerService = dependencies[Modules.CUSTOMER]
    this.locking = dependencies[Modules.LOCKING]
    this.logger = dependencies[ContainerRegistrationKeys.LOGGER]
    this.otpChallengeRepository = dependencies.otpChallengeRepository
    this.jwtConfig = dependencies[ContainerRegistrationKeys.CONFIG_MODULE].projectConfig.http
    this.config = this.readConfig()
    this.smsProvider = createSmsProvider({
      logger: this.logger,
      debugLog: this.config.debugLog,
      nodeEnv: this.config.nodeEnv,
    })
  }

  async requestOtp(input: RequestOtpInput): Promise<void> {
    const phone = this.normalizePhone(input.phone)
    await this.locking.execute(`otp-auth:request:${phone}`, async () => {
      await this.requestOtpForPhone(phone, input)
    })
  }

  private async requestOtpForPhone(phone: string, input: RequestOtpInput): Promise<void> {
    if (this.config.smsDisabled) {
      throw new OtpAuthError("OTP_SMS_PROVIDER_UNAVAILABLE")
    }
    const ipAddress = this.cleanMetadata(input.ipAddress, 128)
    const userAgent = this.cleanMetadata(input.userAgent, 512)

    await this.enforceRequestRateLimit(phone, ipAddress)
    await this.expireOtpChallenges(phone)

    const otp = this.generateOtp()
    const codeHash = this.hashOtp(phone, otp)
    let challenge: OtpChallengeDTO
    try {
      challenge = await this.createOtpChallenge(phone, codeHash, ipAddress, userAgent)
    } catch (error) {
      if (isOtpChallengeUniqueViolation(error)) {
        throw new OtpAuthError("OTP_REQUEST_COOLDOWN")
      }
      throw error
    }
    try {
      await this.sendOtp(phone, otp)
    } catch (error) {
      // The challenge was never reported as delivered. Consume only this new
      // challenge; a prior delivered code remains usable during provider failure.
      await this.updateOtpChallenges({ id: challenge.id, consumed_at: new Date() })
      throw error
    }
    await this.consumePriorOtpChallenges(phone, challenge.id)
  }

  async verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult> {
    const phone = this.normalizePhone(input.phone)
    const ipAddress = this.cleanMetadata(input.ipAddress, 128)
    const verify = async () => await this.locking.execute(
      `otp-auth:verify:${phone}`,
      async () => await this.verifyOtpForPhone(phone, input)
    )
    return ipAddress
      ? await this.locking.execute(`otp-auth:verify-ip:${ipAddress}`, verify)
      : await verify()
  }

  private async verifyOtpForPhone(phone: string, input: VerifyOtpInput): Promise<VerifyOtpResult> {
    const ipAddress = this.cleanMetadata(input.ipAddress, 128)

    if (!/^\d{6}$/.test(input.otp)) {
      throw new OtpAuthError("OTP_CODE_INVALID_FORMAT")
    }

    await this.recordAndEnforceVerifyRateLimit(ipAddress)

    const challenge = await this.findLatestChallenge(phone)

    if (!challenge) {
      throw new OtpAuthError("OTP_INVALID")
    }

    if (challenge.consumed_at) {
      throw new OtpAuthError("OTP_CONSUMED")
    }

    if (toDate(challenge.expires_at).getTime() <= Date.now()) {
      throw new OtpAuthError("OTP_EXPIRED")
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new OtpAuthError("OTP_TOO_MANY_ATTEMPTS")
    }

    if (!this.compareOtp(phone, input.otp, challenge.code_hash)) {
      const attempts = challenge.attempts + 1
      await this.updateOtpChallenges({
        id: challenge.id,
        attempts,
        ...(attempts >= challenge.max_attempts ? { consumed_at: new Date() } : {}),
      })

      throw new OtpAuthError("OTP_INVALID")
    }

    if (!await this.consumeOtpChallenge(challenge)) {
      throw new OtpAuthError("OTP_CONSUMED")
    }

    const customer = await this.findOrCreateCustomer(phone)
    const authIdentity = await this.findOrCreateAuthIdentity(phone, customer.id)
    const token = this.createCustomerJwt(authIdentity, customer.id)

    return {
      token,
      customer: {
        id: customer.id,
        phone: customer.phone,
        email: customer.email,
        has_account: customer.has_account,
        metadata: customer.metadata,
      },
    }
  }

  normalizePhone(phone: string): string {
    return normalizeIranianMobilePhone(phone)
  }

  generateOtp(): string {
    if (this.config.debugUseFixedCode) {
      if (!this.config.debugFixedCode) {
        throw new Error("OTP_DEBUG_FIXED_CODE must be configured when OTP_DEBUG_USE_FIXED_CODE=true")
      }

      return this.config.debugFixedCode
    }

    return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0")
  }

  hashOtp(phone: string, otp: string): string {
    return crypto.createHmac("sha256", this.config.hashSecret).update(`${phone}:${otp}`).digest("hex")
  }

  compareOtp(phone: string, otp: string, expectedHash: string): boolean {
    const submittedHash = this.hashOtp(phone, otp)
    const submittedBuffer = Buffer.from(submittedHash, "hex")
    const expectedBuffer = Buffer.from(expectedHash, "hex")

    return submittedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(submittedBuffer, expectedBuffer)
  }

  async enforceRequestRateLimit(phone: string, ipAddress?: string | null): Promise<void> {
    const cooldownSince = new Date(Date.now() - this.config.requestCooldownSeconds * 1000)
    const recentPhoneChallenges = await this.listOtpChallenges(
      { phone, created_at: { $gte: cooldownSince } },
      { take: 1, order: { created_at: "DESC" } } as ListConfig<OtpChallengeDTO>
    )

    if (recentPhoneChallenges.length > 0) {
      throw new OtpAuthError("OTP_REQUEST_COOLDOWN")
    }

    const windowSince = new Date(Date.now() - this.config.requestWindowSeconds * 1000)
    const [, phoneCount] = await this.listAndCountOtpChallenges({ phone, created_at: { $gte: windowSince } })

    if (phoneCount >= this.config.maxRequestsPerPhone) {
      throw new OtpAuthError("OTP_TOO_MANY_REQUESTS")
    }

    if (ipAddress) {
      const [, ipCount] = await this.listAndCountOtpChallenges({ ip_address: ipAddress, created_at: { $gte: windowSince } })

      if (ipCount >= this.config.maxRequestsPerIp) {
        throw new OtpAuthError("OTP_TOO_MANY_REQUESTS")
      }
    }
  }

  async recordAndEnforceVerifyRateLimit(ipAddress?: string | null): Promise<void> {
    if (!ipAddress) {
      return
    }

    const connection = this.otpChallengeRepository.getActiveManager().getConnection?.()
    if (!connection) {
      throw new Error("OTP persistence connection is unavailable")
    }
    await connection.execute(
      `insert into otp_verification_attempt (id, ip_address, created_at, updated_at) values (?, ?, now(), now())`,
      [`otpva_${crypto.randomUUID()}`, ipAddress]
    )
    const windowSince = new Date(Date.now() - this.config.verifyWindowSeconds * 1000)
    const [result] = await connection.execute(
      `select count(*) as count from otp_verification_attempt where ip_address = ? and created_at >= ? and deleted_at is null`,
      [ipAddress, windowSince]
    )
    const ipCount = Number(result?.count ?? 0)

    if (ipCount > this.config.maxVerifyAttemptsPerIp) {
      throw new OtpAuthError("OTP_TOO_MANY_ATTEMPTS")
    }
  }

  async createOtpChallenge(
    phone: string,
    codeHash: string,
    ipAddress?: string | null,
    userAgent?: string | null
  ): Promise<OtpChallengeDTO> {
    return await this.createOtpChallenges({
      phone,
      code_hash: codeHash,
      expires_at: new Date(Date.now() + this.config.ttlSeconds * 1000),
      attempts: 0,
      max_attempts: this.config.maxAttempts,
      consumed_at: null,
      ip_address: ipAddress || null,
      user_agent: userAgent || null,
    })
  }

  async expireOtpChallenges(phone: string): Promise<void> {
    await this.updateOtpChallenges({
      selector: { phone, consumed_at: null, expires_at: { $lte: new Date() } },
      data: { consumed_at: new Date() },
    })
  }

  async consumePriorOtpChallenges(phone: string, currentChallengeId: string): Promise<void> {
    await this.updateOtpChallenges({
      selector: { phone, id: { $ne: currentChallengeId }, consumed_at: null },
      data: { consumed_at: new Date() },
    })
  }

  async consumeOtpChallenge(challenge: OtpChallengeDTO): Promise<boolean> {
    const connection = this.otpChallengeRepository.getActiveManager().getConnection?.()
    if (!connection) {
      throw new Error("OTP persistence connection is unavailable")
    }
    const result = await connection.execute(
      `update otp_challenge
       set consumed_at = now(), updated_at = now()
       where id = ? and consumed_at is null and expires_at > now() and attempts < ?
       returning id`,
      [challenge.id, challenge.max_attempts]
    )

    return result.length === 1
  }

  async sendOtp(phone: string, otp: string): Promise<void> {
    const startedAt = Date.now()
    this.logger?.info(`OTP_DELIVERY_REQUESTED provider=${this.config.smsProvider} phone=${maskPhone(phone)}`)
    try {
      await this.smsProvider.sendOtp(phone, otp)
      this.logger?.info(`OTP_DELIVERY_SUCCEEDED provider=${this.config.smsProvider} phone=${maskPhone(phone)} duration_ms=${Date.now() - startedAt}`)
    } catch (error) {
      const providerStatus = error instanceof OtpDeliveryError && error.providerStatus ? ` provider_status=${error.providerStatus}` : ""
      const kind = error instanceof OtpDeliveryError ? error.kind : "unknown"
      this.logger?.error(`OTP_DELIVERY_FAILED provider=${this.config.smsProvider} phone=${maskPhone(phone)} kind=${kind}${providerStatus} duration_ms=${Date.now() - startedAt}`)
      throw new OtpAuthError("OTP_SMS_DELIVERY_FAILED")
    }
  }

  private readConfig(): OtpConfig {
    const nodeEnv = process.env.NODE_ENV || "development"
    const smsProvider = process.env.SMS_PROVIDER || "dev"
    const hashSecret = process.env.OTP_HASH_SECRET || this.jwtConfig.jwtSecret
    const isProduction = nodeEnv === "production"
    const debugUseFixedCode = !isProduction && process.env.OTP_DEBUG_USE_FIXED_CODE === "true"
    const debugFixedCode = process.env.OTP_DEBUG_FIXED_CODE

    if (isProduction && !process.env.OTP_HASH_SECRET) {
      throw new Error("OTP_HASH_SECRET must be configured in production")
    }
    if (isProduction && smsProvider !== "kavenegar") {
      throw new Error("SMS_PROVIDER=kavenegar is required in production")
    }
    if (smsProvider !== "dev" && smsProvider !== "disabled" && smsProvider !== "kavenegar") {
      throw new Error(`Unsupported SMS_PROVIDER "${smsProvider}". Add a SmsProvider implementation before enabling it.`)
    }
    if (smsProvider === "kavenegar") {
      if (!process.env.KAVENEGAR_API_KEY?.trim() || !process.env.KAVENEGAR_OTP_TEMPLATE?.trim()) {
        throw new Error("KAVENEGAR_API_KEY and KAVENEGAR_OTP_TEMPLATE are required when SMS_PROVIDER=kavenegar")
      }
      const timeoutMs = Number(process.env.KAVENEGAR_REQUEST_TIMEOUT_MS || "5000")
      if (!/^\d+$/.test(process.env.KAVENEGAR_REQUEST_TIMEOUT_MS || "5000") || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
        throw new Error("KAVENEGAR_REQUEST_TIMEOUT_MS must be a positive integer no greater than 2147483647")
      }
    }

    if (!isProduction && (debugUseFixedCode || debugFixedCode) && !/^\d{6}$/.test(debugFixedCode ?? "")) {
      throw new Error(
        "OTP_DEBUG_FIXED_CODE must be exactly 6 numeric digits when configured for development OTP debugging"
      )
    }

    return {
      ttlSeconds: readPositiveInteger("OTP_TTL_SECONDS", 300),
      maxAttempts: readPositiveInteger("OTP_MAX_ATTEMPTS", 5),
      requestCooldownSeconds: readPositiveInteger("OTP_REQUEST_COOLDOWN_SECONDS", 60),
      requestWindowSeconds: readPositiveInteger("OTP_REQUEST_WINDOW_SECONDS", 3600),
      maxRequestsPerPhone: readPositiveInteger("OTP_MAX_REQUESTS_PER_PHONE", 5),
      maxRequestsPerIp: readPositiveInteger("OTP_MAX_REQUESTS_PER_IP", 20),
      verifyWindowSeconds: readPositiveInteger("OTP_VERIFY_WINDOW_SECONDS", 3600),
      maxVerifyAttemptsPerIp: readPositiveInteger("OTP_MAX_VERIFY_ATTEMPTS_PER_IP", 100),
      debugLog: process.env.OTP_DEBUG_LOG === "true",
      debugUseFixedCode,
      ...(debugUseFixedCode ? { debugFixedCode } : {}),
      hashSecret,
      nodeEnv,
      smsProvider,
      smsDisabled: smsProvider === "disabled",
    }
  }

  private async findLatestChallenge(phone: string): Promise<OtpChallengeDTO | undefined> {
    const challenges = await this.listOtpChallenges(
      { phone },
      { take: 1, order: { created_at: "DESC" } } as ListConfig<OtpChallengeDTO>
    )

    return challenges[0]
  }

  private async findOrCreateCustomer(phone: string): Promise<CustomerDTO> {
    const existing = await this.customerService.listCustomers(
      { phone } as unknown as FilterableCustomerProps,
      { take: 1 }
    )

    if (existing[0]) {
      const metadata = this.mergeCustomerMetadata(existing[0].metadata)
      return await this.customerService.updateCustomers(existing[0].id, {
        phone,
        metadata,
      })
    }

    return await this.customerService.createCustomers({
      phone,
      has_account: true,
      metadata: this.mergeCustomerMetadata(),
    })
  }

  private async findOrCreateAuthIdentity(phone: string, customerId: string): Promise<AuthIdentityDTO> {
    const identities = await this.authService.listAuthIdentities(
      { provider_identities: { provider: OTP_PROVIDER, entity_id: phone } },
      { take: 1, relations: ["provider_identities"] }
    )

    const appMetadata = { customer_id: customerId }

    if (identities[0]) {
      const identity = await this.authService.updateAuthIdentities({
        id: identities[0].id,
        app_metadata: {
          ...(identities[0].app_metadata ?? {}),
          ...appMetadata,
        },
      })

      return {
        ...identity,
        provider_identities: identities[0].provider_identities,
      }
    }

    return await this.authService.createAuthIdentities({
      app_metadata: appMetadata,
      provider_identities: [
        {
          provider: OTP_PROVIDER,
          entity_id: phone,
          user_metadata: { phone },
        },
      ],
    })
  }

  private createCustomerJwt(authIdentity: AuthIdentityDTO, customerId: string): string {
    return generateJwtToken(
      {
        actor_id: customerId,
        actor_type: "customer",
        auth_identity_id: authIdentity.id,
        auth_provider: OTP_PROVIDER,
        app_metadata: {
          ...(authIdentity.app_metadata ?? {}),
          customer_id: customerId,
        },
        user_metadata: { phone: authIdentity.provider_identities?.[0]?.entity_id },
      },
      {
        secret: this.jwtConfig.jwtSecret,
        expiresIn: this.jwtConfig.jwtExpiresIn,
        jwtOptions: this.jwtConfig.jwtOptions,
      }
    )
  }

  private mergeCustomerMetadata(metadata?: Record<string, unknown> | null): Record<string, unknown> {
    return {
      ...(metadata ?? {}),
      phone_verified: true,
      phone_verified_at: new Date().toISOString(),
    }
  }

  private cleanMetadata(value: string | null | undefined, maxLength: number): string | null {
    if (!value) {
      return null
    }

    return value.slice(0, maxLength)
  }
}

export default OtpAuthService
