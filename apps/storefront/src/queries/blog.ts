import { queryOptions, useMutation, useQuery } from "@tanstack/react-query"

import { blogHomepageService } from "@lib/blog/homepage"
import { blogReadService } from "@lib/blog/read"
import { blogViewService } from "@lib/blog/view"

import { queryKeys } from "./keys"

export const homepageBlogQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.blog.homepage,
    queryFn: blogHomepageService.list,
    staleTime: 10 * 60 * 1000,
  })

export const useHomepageBlogQuery = () => useQuery(homepageBlogQueryOptions())

export const blogListingQueryOptions = (page: number) =>
  queryOptions({
    queryKey: queryKeys.blog.listing(page),
    queryFn: () => blogReadService.list(page),
  })

export const blogCategoryQueryOptions = (slug: string, page: number) =>
  queryOptions({
    queryKey: queryKeys.blog.category(slug, page),
    queryFn: () => blogReadService.category(slug, page),
  })

export const blogArticleQueryOptions = (slug: string) =>
  queryOptions({
    queryKey: queryKeys.blog.article(slug),
    queryFn: () => blogReadService.article(slug),
  })

export const useBlogListingQuery = (page: number) =>
  useQuery(blogListingQueryOptions(page))

export const useBlogCategoryQuery = (slug: string, page: number) =>
  useQuery(blogCategoryQueryOptions(slug, page))

export const useBlogArticleQuery = (slug: string) =>
  useQuery(blogArticleQueryOptions(slug))

export const useIncrementArticleViewMutation = () =>
  useMutation({
    mutationFn: (articleId: string) =>
      blogViewService.incrementArticleView(articleId),
  })
