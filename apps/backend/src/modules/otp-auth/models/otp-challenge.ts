import { model } from "@medusajs/framework/utils"

const OtpChallenge = model.define(
  { name: "OtpChallenge", tableName: "otp_challenge" },
  {
    id: model.id({ prefix: "otpch" }).primaryKey(),
    phone: model.text().index("IDX_otp_challenge_phone"),
    code_hash: model.text(),
    expires_at: model.dateTime().index("IDX_otp_challenge_expires_at"),
    attempts: model.number().default(0),
    max_attempts: model.number().default(5),
    consumed_at: model.dateTime().nullable(),
    ip_address: model.text().nullable(),
    user_agent: model.text().nullable(),
  }
)

export default OtpChallenge
