"use client"

import { useEffect } from "react"

export function ArticleViewTracker({ articleId }: { articleId: string }) {
  useEffect(() => {
    const storageKey = `blog:viewed:${articleId}`
    try {
      if (sessionStorage.getItem(storageKey)) return
      sessionStorage.setItem(storageKey, "pending")
      void fetch(`/api/blog/articles/${encodeURIComponent(articleId)}/view`, {
        method: "POST",
        keepalive: true,
      })
        .then((response) => {
          if (response.ok) sessionStorage.setItem(storageKey, "1")
          else sessionStorage.removeItem(storageKey)
        })
        .catch(() => sessionStorage.removeItem(storageKey))
    } catch {
      // Storage can be unavailable in privacy-restricted browser contexts.
    }
  }, [articleId])

  return null
}
