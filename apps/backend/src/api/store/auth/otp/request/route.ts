import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { Logger } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "zod"

import { OTP_AUTH_MODULE } from "../../../../../modules/otp-auth"
import {
  createOtpAuthErrorResponse,
  getOtpAuthSuccessMessageFa,
  OtpAuthError,
} from "../../../../../modules/otp-auth/errors"
import OtpAuthService from "../../../../../modules/otp-auth/service"

const requestOtpSchema = z.object({
  phone: z.string().min(1),
})

type RequestOtpBody = {
  phone?: unknown
}

const getClientIp = (req: MedusaRequest): string | null => {
  const forwardedFor = req.headers["x-forwarded-for"]

  if (typeof forwardedFor === "string") {
    return forwardedFor.split(",")[0]?.trim() || null
  }

  if (Array.isArray(forwardedFor)) {
    return forwardedFor[0]?.split(",")[0]?.trim() || null
  }

  return req.ip || null
}

const getUserAgent = (req: MedusaRequest): string | null => {
  const userAgent = req.headers["user-agent"]

  return typeof userAgent === "string" ? userAgent : null
}

const getRequestBody = (body: unknown): RequestOtpBody => {
  if (!body || typeof body !== "object") {
    return {}
  }

  return body as RequestOtpBody
}

const logUnexpectedOtpError = (req: MedusaRequest, error: unknown): void => {
  try {
    const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
    logger.error(error instanceof Error ? error.message : "Unexpected OTP request error")
  } catch {
    // Logger is best-effort in Store API route error handling.
  }
}

const sendOtpErrorResponse = (res: MedusaResponse, error: OtpAuthError): void => {
  res.status(error.statusCode).json(createOtpAuthErrorResponse(error))
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const body = getRequestBody(req.body)

    if (typeof body.phone !== "string" || body.phone.trim().length === 0) {
      throw new OtpAuthError("OTP_PHONE_REQUIRED")
    }

    const parsed = requestOtpSchema.safeParse(body)

    if (!parsed.success) {
      throw new OtpAuthError("OTP_PHONE_INVALID")
    }

    const otpAuthService = req.scope.resolve<OtpAuthService>(OTP_AUTH_MODULE)

    await otpAuthService.requestOtp({
      phone: parsed.data.phone,
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
    })

    res.status(200).json({
      success: true,
      message: getOtpAuthSuccessMessageFa("OTP_REQUEST_SENT"),
    })
  } catch (error) {
    if (error instanceof OtpAuthError) {
      sendOtpErrorResponse(res, error)
      return
    }

    logUnexpectedOtpError(req, error)
    sendOtpErrorResponse(res, new OtpAuthError("OTP_INTERNAL_ERROR"))
  }
}
