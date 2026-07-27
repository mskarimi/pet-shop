import type { ArticleBlock } from "@lib/strapi/types"

export const normalizePage = (value: string | undefined) => {
  if (!value || !/^[1-9]\d*$/.test(value)) return 1
  const page = Number(value)
  return Number.isSafeInteger(page) ? page : 1
}
export const formatBlogDate = (value?: string | null) =>
  value
    ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "long" }).format(
        new Date(value),
      )
    : null
export const readingTime = (blocks?: ArticleBlock[]) => {
  const words = (blocks ?? [])
    .filter(
      (block): block is Extract<ArticleBlock, { type: "rich-text" }> =>
        block.type === "rich-text",
    )
    .map((block) => block.body.replace(/[`*_#>[\]()!-]/g, " "))
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
  return Math.max(1, Math.ceil(words / 180))
}
