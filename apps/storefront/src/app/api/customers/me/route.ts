import { NextResponse } from "next/server"

import { retrieveCustomer } from "@lib/data/customer"

export async function GET() {
  const customer = await retrieveCustomer()

  return NextResponse.json({ customer })
}
