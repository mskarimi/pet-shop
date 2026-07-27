import type { Article } from "@lib/strapi/types"

export const HOMEPAGE_ARTICLE_TARGET_COUNT = 5
export const HOMEPAGE_NEWEST_QUOTA = 3
export const HOMEPAGE_POPULAR_QUOTA = 2

const identifier = (article: Article) => article.id || article.slug

const appendUnique = (
  target: Article[],
  seen: Set<string>,
  candidates: readonly Article[],
  maximumToAdd: number,
) => {
  let added = 0
  for (const article of candidates) {
    if (added >= maximumToAdd) break
    const key = identifier(article)
    if (seen.has(key)) continue
    seen.add(key)
    target.push(article)
    added += 1
  }
}

/** Stable newest-first selection with unique popular articles and deterministic backfill. */
export const mergeHomepageArticles = (
  newest: readonly Article[],
  popular: readonly Article[],
): Article[] => {
  const selected: Article[] = []
  const seen = new Set<string>()

  appendUnique(selected, seen, newest, HOMEPAGE_NEWEST_QUOTA)
  appendUnique(selected, seen, popular, HOMEPAGE_POPULAR_QUOTA)
  appendUnique(selected, seen, newest, HOMEPAGE_ARTICLE_TARGET_COUNT - selected.length)
  appendUnique(selected, seen, popular, HOMEPAGE_ARTICLE_TARGET_COUNT - selected.length)

  return selected.slice(0, HOMEPAGE_ARTICLE_TARGET_COUNT)
}
