export const OTP_AUTH_ERROR_MESSAGES_FA = {
  OTP_PHONE_REQUIRED: "شماره موبایل الزامی است.",
  OTP_PHONE_INVALID: "شماره موبایل وارد شده معتبر نیست.",
  OTP_CODE_REQUIRED: "کد تایید الزامی است.",
  OTP_CODE_INVALID_FORMAT: "کد تایید باید ۶ رقم باشد.",
  OTP_INVALID: "کد تایید وارد شده صحیح نیست.",
  OTP_EXPIRED: "کد تایید منقضی شده است. لطفاً کد جدید دریافت کنید.",
  OTP_CONSUMED: "کد تایید قبلاً استفاده شده است. لطفاً کد جدید دریافت کنید.",
  OTP_TOO_MANY_ATTEMPTS: "تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً بعداً دوباره تلاش کنید.",
  OTP_REQUEST_COOLDOWN: "لطفاً کمی صبر کنید و سپس دوباره درخواست کد تایید بدهید.",
  OTP_TOO_MANY_REQUESTS: "تعداد درخواست‌های کد تایید بیش از حد مجاز است. لطفاً بعداً دوباره تلاش کنید.",
  OTP_SMS_DELIVERY_FAILED: "ارسال کد تایید در حال حاضر ممکن نیست. لطفاً بعداً دوباره تلاش کنید.",
  OTP_SMS_PROVIDER_UNAVAILABLE: "سرویس ارسال پیامک در حال حاضر فعال نیست. لطفاً بعداً دوباره تلاش کنید.",
  OTP_INTERNAL_ERROR: "خطایی رخ داد. لطفاً بعداً دوباره تلاش کنید.",
} as const

export const OTP_AUTH_SUCCESS_MESSAGES_FA = {
  OTP_REQUEST_SENT: "کد تایید برای شما ارسال شد.",
  OTP_VERIFIED: "ورود با موفقیت انجام شد.",
} as const

export type OtpAuthErrorCode = keyof typeof OTP_AUTH_ERROR_MESSAGES_FA
export type OtpAuthSuccessCode = keyof typeof OTP_AUTH_SUCCESS_MESSAGES_FA

export type OtpAuthErrorResponse = {
  success: false
  code: OtpAuthErrorCode
  message: string
}

export const OTP_AUTH_ERROR_STATUS_CODES: Record<OtpAuthErrorCode, number> = {
  OTP_PHONE_REQUIRED: 400,
  OTP_PHONE_INVALID: 400,
  OTP_CODE_REQUIRED: 400,
  OTP_CODE_INVALID_FORMAT: 400,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  OTP_CONSUMED: 400,
  OTP_TOO_MANY_ATTEMPTS: 429,
  OTP_REQUEST_COOLDOWN: 429,
  OTP_TOO_MANY_REQUESTS: 429,
  OTP_SMS_DELIVERY_FAILED: 502,
  OTP_SMS_PROVIDER_UNAVAILABLE: 503,
  OTP_INTERNAL_ERROR: 500,
}

export const getOtpAuthErrorMessageFa = (code: OtpAuthErrorCode): string => OTP_AUTH_ERROR_MESSAGES_FA[code]

export const getOtpAuthSuccessMessageFa = (code: OtpAuthSuccessCode): string => OTP_AUTH_SUCCESS_MESSAGES_FA[code]

export class OtpAuthError extends Error {
  readonly code: OtpAuthErrorCode
  readonly statusCode: number

  constructor(code: OtpAuthErrorCode, statusCode = OTP_AUTH_ERROR_STATUS_CODES[code]) {
    super(getOtpAuthErrorMessageFa(code))
    this.name = "OtpAuthError"
    this.code = code
    this.statusCode = statusCode
  }
}

export const createOtpAuthErrorResponse = (error: OtpAuthError): OtpAuthErrorResponse => ({
  success: false,
  code: error.code,
  message: getOtpAuthErrorMessageFa(error.code),
})
