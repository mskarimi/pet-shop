import "server-only"

import { mergeHomepageArticles } from "@lib/blog/homepage-articles"
import type { Article } from "@lib/strapi/types"

import {
  listMostViewedHomepageArticles,
  listNewestHomepageArticles,
} from "./client"

export const getHomepageArticles = async (): Promise<Article[]> => {
  const [newest, popular] = await Promise.allSettled([
    listNewestHomepageArticles(),
    listMostViewedHomepageArticles(),
  ])

  if (newest.status === "rejected") {
    console.error("Unable to load newest homepage blog articles", newest.reason)
  }
  if (popular.status === "rejected") {
    console.error("Unable to load popular homepage blog articles", popular.reason)
  }

  return mergeHomepageArticles(
    newest.status === "fulfilled" ? newest.value : [],
    popular.status === "fulfilled" ? popular.value : [],
  )
}
