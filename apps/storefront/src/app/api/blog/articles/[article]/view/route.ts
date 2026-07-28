import { NextResponse } from "next/server"

const apiUrl = () => process.env.STRAPI_API_URL?.replace(/\/$/, "")

export async function POST(
  request: Request,
  { params }: { params: Promise<{ article: string }> },
) {
  const { article: articleId } = await params
  const baseUrl = apiUrl()
  const secret = process.env.STRAPI_VIEW_INCREMENT_SECRET
  const origin = request.headers.get("origin")
  if (
    !baseUrl ||
    !secret ||
    !articleId ||
    origin !== new URL(request.url).origin
  ) {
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

  // The counter is intentionally best-effort and never leaks CMS status/details.
  return new NextResponse(null, { status: response?.ok ? 204 : 503 })
}
