import { queryOptions, useMutation, useQuery } from "@tanstack/react-query"

import { blogHomepageService } from "@lib/blog/homepage"
import { blogViewService } from "@lib/blog/view"

import { queryKeys } from "./keys"

export const homepageBlogQueryOptions = () =>
  queryOptions({
    queryKey: queryKeys.blog.homepage,
    queryFn: blogHomepageService.list,
    staleTime: 10 * 60 * 1000,
  })

export const useHomepageBlogQuery = () => useQuery(homepageBlogQueryOptions())

export const useIncrementArticleViewMutation = () =>
  useMutation({
    mutationFn: (articleId: string) =>
      blogViewService.incrementArticleView(articleId),
  })
