import assert from "node:assert/strict"

import type { Article } from "../src/lib/strapi/types"

const { mergeHomepageArticles } = (await import(
  new URL("../src/lib/blog/homepage-articles.ts", import.meta.url).href,
)) as typeof import("../src/lib/blog/homepage-articles")

const article = (id: string, title = id): Article =>
  ({
    id,
    title,
    slug: `slug-${id}`,
    description: "description",
    category: { id: "category", name: "Category", slug: "category" },
    featured: false,
  })

const ids = (articles: Article[]) => articles.map((item) => item.id)

const newest = [article("1"), article("2"), article("3"), article("4")]
const popular = [article("5"), article("6"), article("7")]

assert.deepEqual(ids(mergeHomepageArticles(newest, popular)), ["1", "2", "3", "5", "6"])
assert.deepEqual(ids(mergeHomepageArticles(newest, [article("2"), article("5")])), ["1", "2", "3", "5", "4"])
assert.deepEqual(ids(mergeHomepageArticles(newest, newest)), ["1", "2", "3", "4"])
assert.deepEqual(ids(mergeHomepageArticles([article("1")], popular)), ["1", "5", "6", "7"])
assert.deepEqual(ids(mergeHomepageArticles([], popular)), ["5", "6", "7"])
assert.deepEqual(ids(mergeHomepageArticles([], [])), [])
assert.deepEqual(
  ids(mergeHomepageArticles([article("one", "same"), article("two", "same")], [])),
  ["one", "two"],
)
const legacy = { ...article("legacy"), id: "", slug: "legacy-slug" }
assert.deepEqual(ids(mergeHomepageArticles([legacy], [legacy])), [""])
assert.equal(mergeHomepageArticles([...newest, article("8")], popular).length, 5)
assert.deepEqual(ids(newest), ["1", "2", "3", "4"])
assert.deepEqual(ids(popular), ["5", "6", "7"])

console.log("homepage article merge checks passed")
