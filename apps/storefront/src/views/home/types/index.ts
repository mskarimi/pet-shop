import { ReactNode } from "react"

export type HomeCategory = {
  title: string
  description: string
  href: string
  icon: ReactNode
  accent: string
}

export type HomeBanner = {
  eyebrow: string
  title: string
  description: string
  actionLabel: string
  tone: "mint" | "amber" | "blue" | "rose"
  icon: ReactNode
}

export type HomeArticle = {
  title: string
  excerpt: string
  category: string
  readTime: string
  icon: ReactNode
}
