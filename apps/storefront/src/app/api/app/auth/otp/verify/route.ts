import { NextResponse } from "next/server"

import { authService } from "@lib/api/services"
import { setAuthToken } from "@lib/data/cookies"
import { transferCart } from "@lib/data/customer"

import { resolveOtpVerifySession } from "./handler"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  let body: unknown = null

  try {
    body = await request.json()
  } catch {
    body = null
  }

  const result = await resolveOtpVerifySession({
    body,
    verifyOtp: authService.verifyOtp,
    setAuthToken,
    transferCart,
  })

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  })
}
