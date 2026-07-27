"use client"

import { useEffect } from "react"

import { useIncrementArticleViewMutation } from "@queries/blog"

export function ArticleViewTracker({ articleId }: { articleId: string }) {
  const { mutate } = useIncrementArticleViewMutation()

  useEffect(() => {
    const storageKey = `blog:viewed:${articleId}`
    try {
      if (sessionStorage.getItem(storageKey)) return
      sessionStorage.setItem(storageKey, "pending")
      mutate(articleId, {
        onSuccess: () => sessionStorage.setItem(storageKey, "1"),
        onError: () => sessionStorage.removeItem(storageKey),
      })
    } catch {
      // Storage can be unavailable in privacy-restricted browser contexts.
    }
  }, [articleId, mutate])

  return null
}
