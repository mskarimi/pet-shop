import { NextRequest, NextResponse } from "next/server"

import { normalizePage } from "@lib/blog/format"
import { listArticles, listCategories } from "@lib/strapi/client"

export async function GET(request: NextRequest) {
  try {
    const page = normalizePage(
      request.nextUrl.searchParams.get("page") ?? undefined,
    )
    const [articles, categories] = await Promise.all([
      listArticles(page),
      listCategories(),
    ])
    return NextResponse.json({ articles, categories })
  } catch {
    return NextResponse.json(
      { message: "Unable to load blog content" },
      { status: 503 },
    )
  }
}
