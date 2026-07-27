"use client"

import { useMutation } from "@tanstack/react-query"

import { blogViewService } from "@lib/blog/view"

export const useIncrementArticleViewMutation = () =>
  useMutation({
    mutationFn: (articleId: string) =>
      blogViewService.incrementArticleView(articleId),
  })
