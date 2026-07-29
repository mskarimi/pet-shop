import { NextRequest, NextResponse } from "next/server"

import { normalizePage } from "@lib/blog/format"
import { getCategory, listCategoryArticles } from "@lib/strapi/client"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ categorySlug: string }> },
) {
  try {
    const { categorySlug } = await params
    const category = await getCategory(categorySlug)
    if (!category) {
      return NextResponse.json(
        { message: "Blog category not found" },
        { status: 404 },
      )
    }
    const page = normalizePage(
      request.nextUrl.searchParams.get("page") ?? undefined,
    )
    const articles = await listCategoryArticles(category.slug, page)
    return NextResponse.json({ category, articles })
  } catch {
    return NextResponse.json(
      { message: "Unable to load blog content" },
      { status: 503 },
    )
  }
}
