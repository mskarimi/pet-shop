import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import { OTP_AUTH_MODULE } from "../../../../../modules/otp-auth"
import OtpAuthService from "../../../../../modules/otp-auth/service"

const verifyOtpSchema = z.object({
  phone: z.string().min(1),
  otp: z.string().regex(/^\d{6}$/),
})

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

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = verifyOtpSchema.safeParse(req.body)

  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid OTP")
  }

  const otpAuthService = req.scope.resolve<OtpAuthService>(OTP_AUTH_MODULE)
  const result = await otpAuthService.verifyOtp({
    phone: parsed.data.phone,
    otp: parsed.data.otp,
    ipAddress: getClientIp(req),
    userAgent: req.headers["user-agent"] || null,
  })

  res.status(200).json(result)
}
