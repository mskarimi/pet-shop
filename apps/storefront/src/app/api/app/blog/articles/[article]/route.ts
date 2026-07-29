import { NextResponse } from "next/server"

import { getArticle, relatedArticles } from "@lib/strapi/client"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ article: string }> },
) {
  try {
    const { article: articleSlug } = await params
    const article = await getArticle(articleSlug)
    if (!article) {
      return NextResponse.json(
        { message: "Blog article not found" },
        { status: 404 },
      )
    }
    return NextResponse.json({
      article,
      related: await relatedArticles(article),
    })
  } catch {
    return NextResponse.json(
      { message: "Unable to load blog content" },
      { status: 503 },
    )
  }
}
