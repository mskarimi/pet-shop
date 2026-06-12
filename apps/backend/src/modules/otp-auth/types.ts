export type OtpChallengeDTO = {
  id: string
  phone: string
  code_hash: string
  expires_at: Date | string
  attempts: number
  max_attempts: number
  consumed_at: Date | string | null
  ip_address: string | null
  user_agent: string | null
  created_at: Date | string
  updated_at: Date | string
  deleted_at?: Date | string | null
}

export type RequestOtpInput = {
  phone: string
  ipAddress?: string | null
  userAgent?: string | null
}

export type VerifyOtpInput = RequestOtpInput & {
  otp: string
}

export type VerifyOtpResult = {
  token: string
  customer: {
    id: string
    phone: string | null
    email?: string | null
    has_account?: boolean
    metadata?: Record<string, unknown>
  }
}
