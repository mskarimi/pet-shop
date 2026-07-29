const viewRoute = (articleId: string) =>
  `/api/app/blog/articles/${encodeURIComponent(articleId)}/view`

export const blogViewService = {
  incrementArticleView: async (articleId: string): Promise<void> => {
    const response = await fetch(viewRoute(articleId), {
      method: "POST",
      keepalive: true,
    })

    if (!response.ok) {
      throw new Error("Unable to increment article view")
    }
  },
}
