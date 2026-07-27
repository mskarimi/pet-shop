import { revalidatePath, revalidateTag } from "next/cache"
import { NextResponse } from "next/server"

const unauthorized = () =>
  NextResponse.json({ message: "Unauthorized" }, { status: 401 })

export async function POST(request: Request) {
  const secret = process.env.STRAPI_REVALIDATE_SECRET
  const supplied = request.headers.get("x-strapi-revalidate-secret")
  if (!secret || !supplied || supplied !== secret) return unauthorized()
  const payload: unknown = await request.json().catch(() => null)
  const record =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : {}
  const slug = typeof record.slug === "string" ? record.slug : null
  const categorySlug =
    typeof record.categorySlug === "string" ? record.categorySlug : null
  revalidateTag("strapi:articles")
  revalidateTag("strapi:homepage-articles")
  revalidateTag("strapi:categories")
  revalidatePath("/blog")
  revalidatePath("/")
  revalidatePath("/sitemap.xml")
  if (slug) revalidatePath(`/blog/${slug}`)
  if (categorySlug) revalidatePath(`/blog/category/${categorySlug}`)
  return NextResponse.json({ revalidated: true })
}
