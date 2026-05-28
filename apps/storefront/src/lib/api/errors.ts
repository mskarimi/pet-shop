import { AxiosError } from "axios"

export type ApiErrorPayload = {
  message?: string
  error?: string
  code?: string
  type?: string
  details?: unknown
}

export class ApiError extends Error {
  readonly status?: number
  readonly code?: string
  readonly details?: unknown

  constructor(
    message: string,
    options?: { status?: number; code?: string; details?: unknown },
  ) {
    super(message)
    this.name = "ApiError"
    this.status = options?.status
    this.code = options?.code
    this.details = options?.details
  }
}

const getErrorMessage = (payload: unknown, fallback: string) => {
  if (payload && typeof payload === "object") {
    const errorPayload = payload as ApiErrorPayload

    if (typeof errorPayload.message === "string") {
      return errorPayload.message
    }

    if (typeof errorPayload.error === "string") {
      return errorPayload.error
    }
  }

  return fallback
}

const getErrorCode = (payload: unknown, fallback?: string) => {
  if (payload && typeof payload === "object") {
    const errorPayload = payload as ApiErrorPayload

    if (typeof errorPayload.code === "string") {
      return errorPayload.code
    }

    if (typeof errorPayload.type === "string") {
      return errorPayload.type
    }
  }

  return fallback
}

export const normalizeApiError = (error: unknown): ApiError => {
  if (error instanceof ApiError) {
    return error
  }

  if (error instanceof AxiosError) {
    const status = error.response?.status
    const payload = error.response?.data

    return new ApiError(getErrorMessage(payload, error.message), {
      status,
      code: getErrorCode(payload, error.code),
      details: payload,
    })
  }

  if (error instanceof Error) {
    return new ApiError(error.message)
  }

  return new ApiError("An unknown API error occurred", { details: error })
}
