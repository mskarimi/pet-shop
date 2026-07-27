import type { MetadataRoute } from "next"
import { getBaseURL } from "@lib/util/env"
export default function robots(): MetadataRoute.Robots {
  const base = getBaseURL()
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${base}/sitemap.xml`,
  }
}
