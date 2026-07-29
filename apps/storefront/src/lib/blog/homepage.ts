import type { Article } from "@lib/strapi/types"

const homepageRoute = "/api/app/blog/homepage"

export const blogHomepageService = {
  list: async (): Promise<Article[]> => {
    const response = await fetch(homepageRoute)

    if (!response.ok) {
      throw new Error("Unable to load homepage blog articles")
    }

    const payload: unknown = await response.json()
    if (
      !payload ||
      typeof payload !== "object" ||
      !Array.isArray((payload as { articles?: unknown }).articles)
    ) {
      throw new Error("Invalid homepage blog response")
    }

    return (payload as { articles: Article[] }).articles
  },
}
