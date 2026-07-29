import { NextResponse } from "next/server"

import { getHomepageArticles } from "@lib/strapi/homepage"

export async function GET() {
  try {
    return NextResponse.json({ articles: await getHomepageArticles() })
  } catch {
    return NextResponse.json(
      { message: "Unable to load homepage blog articles" },
      { status: 503 },
    )
  }
}
