import { NextResponse } from "next/server"

import { customerService } from "@lib/api/services/customers"
import { getStoreRequestHeaders } from "@lib/data/cookies"

const unauthorized = () =>
  NextResponse.json({ customer: null }, { status: 401 })

export async function GET() {
  const headers = await getStoreRequestHeaders()

  if (!headers.authorization) {
    return unauthorized()
  }

  try {
    const response = await customerService.retrieveMe(
      { fields: "*orders" },
      { headers },
    )

    return NextResponse.json(response)
  } catch {
    return unauthorized()
  }
}
