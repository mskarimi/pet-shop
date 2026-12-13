import { NextResponse } from "next/server"

import { customerService } from "@lib/api/services/customers"
import { getStoreRequestHeaders } from "@lib/data/cookies"

import { resolveCustomerMeBridge } from "./bridge"

export const dynamic = "force-dynamic"

export async function GET() {
  const result = await resolveCustomerMeBridge({
    getHeaders: getStoreRequestHeaders,
    retrieveMe: customerService.retrieveMe,
  })

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  })
}
