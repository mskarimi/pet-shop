import { HomeArticle, HomeBanner, HomeCategory } from "../types"

export const petCategories: HomeCategory[] = [
  {
    title: "Cat",
    description: "Food, litter, toys",
    href: "/store",
    icon: "🐈",
    accent: "bg-orange-50",
  },
  {
    title: "Dog",
    description: "Meals, treats, care",
    href: "/store",
    icon: "🐕",
    accent: "bg-emerald-50",
  },
  {
    title: "Bird",
    description: "Seed, cages, health",
    href: "/store",
    icon: "🦜",
    accent: "bg-sky-50",
  },
  {
    title: "Fish",
    description: "Aquarium essentials",
    href: "/store",
    icon: "🐠",
    accent: "bg-cyan-50",
  },
  {
    title: "Small pets",
    description: "Hamster & rabbit",
    href: "/store",
    icon: "🐹",
    accent: "bg-amber-50",
  },
  {
    title: "Veterinary",
    description: "Diet & supplements",
    href: "/store",
    icon: "🩺",
    accent: "bg-rose-50",
  },
]

export const promotionalBanners: HomeBanner[] = [
  {
    eyebrow: "Healthy routines",
    title: "Vet-approved nutrition for every life stage",
    description:
      "Shop curated dry food, wet food, treats, and supplements with easy recurring delivery.",
    actionLabel: "Explore nutrition",
    tone: "mint",
    icon: "🥣",
  },
  {
    eyebrow: "Weekend campaign",
    title: "Bundle toys, grooming, and litter essentials",
    description:
      "Create a care basket and discover soft savings across daily essentials.",
    actionLabel: "Build a bundle",
    tone: "amber",
    icon: "🎁",
  },
]

export const brands = [
  "Acana",
  "Royal Canin",
  "Hill's",
  "Pro Plan",
  "N&D",
  "Whiskas",
  "Felicia",
  "Brit Care",
]

export const articles: HomeArticle[] = [
  {
    title: "How to transition your pet to a new food safely",
    excerpt:
      "A simple seven-day plan that keeps sensitive stomachs comfortable.",
    category: "Nutrition",
    readTime: "4 min read",
    icon: "🥗",
  },
  {
    title: "The modern checklist for a calmer grooming day",
    excerpt:
      "Tools, timing, and positive reinforcement tips for cats and dogs.",
    category: "Care",
    readTime: "6 min read",
    icon: "🛁",
  },
  {
    title: "Smart enrichment ideas for indoor pets",
    excerpt:
      "Turn mealtime and playtime into confidence-building daily rituals.",
    category: "Wellness",
    readTime: "5 min read",
    icon: "🧩",
  },
]

export const trustHighlights = [
  { label: "Same-day dispatch", value: "24h" },
  { label: "Curated brands", value: "120+" },
  { label: "Happy pet parents", value: "50k+" },
]
