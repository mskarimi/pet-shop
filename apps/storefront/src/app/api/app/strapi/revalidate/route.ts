import { revalidatePath, revalidateTag } from "next/cache"
import { NextResponse } from "next/server"

const unauthorized = () =>
  NextResponse.json({ message: "Unauthorized" }, { status: 401 })

const contentType = (payload: Record<string, unknown>) => {
  const value = payload.model ?? payload.contentType ?? payload.uid
  if (typeof value !== "string") return null
  const normalized = value.replace(/^api::/, "")
  return normalized.includes(".") ? normalized : `${normalized}.${normalized}`
}

export async function POST(request: Request) {
  const secret = process.env.STRAPI_REVALIDATE_SECRET
  const supplied = request.headers.get("x-strapi-revalidate-secret")
  if (!secret || !supplied || supplied !== secret) return unauthorized()
  const payload: unknown = await request.json().catch(() => null)
  const record =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : {}
  const type = contentType(record)
  if (!type)
    return NextResponse.json(
      { message: "Invalid content type" },
      { status: 400 },
    )
  const slug = typeof record.slug === "string" ? record.slug : null
  const categorySlug =
    typeof record.categorySlug === "string" ? record.categorySlug : null
  switch (type) {
    case "article.article":
      revalidateTag("strapi:articles")
      revalidateTag("strapi:homepage-articles")
      revalidateTag("strapi:categories")
      revalidatePath("/blog")
      revalidatePath("/")
      revalidatePath("/sitemap.xml")
      if (slug) revalidatePath(`/blog/${slug}`)
      break
    case "category.category":
      revalidateTag("strapi:categories")
      revalidateTag("strapi:articles")
      revalidateTag("strapi:homepage-articles")
      revalidatePath("/blog")
      revalidatePath("/sitemap.xml")
      if (categorySlug) revalidatePath(`/blog/category/${categorySlug}`)
      break
    case "home-page.home-page":
      revalidateTag("strapi:home")
      revalidateTag("strapi:faq")
      revalidatePath("/")
      revalidatePath("/sitemap.xml")
      break
    case "faq.faq":
      revalidateTag("strapi:faq")
      revalidateTag("strapi:home")
      revalidatePath("/")
      break
    case "shipping-page.shipping-page":
      revalidateTag("strapi:shipping")
      revalidatePath("/shipping")
      revalidatePath("/sitemap.xml")
      break
    case "return-page.return-page":
      revalidateTag("strapi:return")
      revalidatePath("/returned")
      revalidatePath("/sitemap.xml")
      break
    default:
      return NextResponse.json({ revalidated: false, ignored: true })
  }
  return NextResponse.json({ revalidated: true })
}
