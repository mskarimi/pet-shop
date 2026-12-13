import { NextResponse } from "next/server"

import { refreshNavbarCategories } from "@lib/data/navbar-categories"

export const dynamic = "force-dynamic"

export async function GET() {
  const result = await refreshNavbarCategories()

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  })
}
