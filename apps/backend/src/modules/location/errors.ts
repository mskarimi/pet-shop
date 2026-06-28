export const LOCATION_ERROR_MESSAGES_FA = {
  LOCATION_PROVINCE_INVALID: "استان انتخاب‌شده معتبر نیست",
  LOCATION_CITY_INVALID: "شهر انتخاب‌شده معتبر نیست",
  LOCATION_CITY_PROVINCE_MISMATCH: "شهر انتخاب‌شده متعلق به استان انتخاب‌شده نیست",
  LOCATION_INACTIVE: "امکان انتخاب این استان یا شهر وجود ندارد",
  LOCATION_INTERNAL_ERROR: "خطایی رخ داد. لطفاً بعداً دوباره تلاش کنید.",
} as const

export type LocationErrorCode = keyof typeof LOCATION_ERROR_MESSAGES_FA

export type LocationErrorResponse = {
  success: false
  code: LocationErrorCode
  message: string
}

export const LOCATION_ERROR_STATUS_CODES: Record<LocationErrorCode, number> = {
  LOCATION_PROVINCE_INVALID: 400,
  LOCATION_CITY_INVALID: 400,
  LOCATION_CITY_PROVINCE_MISMATCH: 400,
  LOCATION_INACTIVE: 400,
  LOCATION_INTERNAL_ERROR: 500,
}

export const getLocationErrorMessageFa = (code: LocationErrorCode): string => LOCATION_ERROR_MESSAGES_FA[code]

export class LocationError extends Error {
  readonly code: LocationErrorCode
  readonly statusCode: number

  constructor(code: LocationErrorCode, statusCode = LOCATION_ERROR_STATUS_CODES[code]) {
    super(getLocationErrorMessageFa(code))
    this.name = "LocationError"
    this.code = code
    this.statusCode = statusCode
  }
}

export const createLocationErrorResponse = (error: LocationError): LocationErrorResponse => ({
  success: false,
  code: error.code,
  message: getLocationErrorMessageFa(error.code),
})
