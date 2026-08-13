import { model } from "@medusajs/framework/utils"

const OtpVerificationAttempt = model.define(
  { name: "OtpVerificationAttempt", tableName: "otp_verification_attempt" },
  {
    id: model.id({ prefix: "otpva" }).primaryKey(),
    ip_address: model.text().index("IDX_otp_verification_attempt_ip_address"),
  }
)

export default OtpVerificationAttempt
