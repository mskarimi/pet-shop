import { NextResponse } from "next/server"

import { getContentBaseUrl } from "@lib/routing/urls"

export async function POST(
  request: Request,
  { params }: { params: Promise<{ article: string }> },
) {
  const { article: articleId } = await params
  const secret = process.env.STRAPI_VIEW_INCREMENT_SECRET
  const origin = request.headers.get("origin")
  if (!secret || !articleId || origin !== new URL(request.url).origin) {
    return new NextResponse(null, { status: 204 })
  }

  let baseUrl: string
  try {
    baseUrl = getContentBaseUrl()
  } catch {
    return new NextResponse(null, { status: 204 })
  }

  const response = await fetch(
    `${baseUrl}/api/articles/${encodeURIComponent(articleId)}/view`,
    {
      method: "POST",
      headers: { "x-strapi-view-increment-secret": secret },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    },
  ).catch(() => null)

  return new NextResponse(null, { status: response?.ok ? 204 : 503 })
}
