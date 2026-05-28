import { Button, Section } from "@components/ui"
import { articles } from "../constants"

export function BlogSection() {
  return (
    <Section
      title="Guides for happier pet care"
      description="Educational content inspired by community-driven pet shops: practical, approachable, and easy to scan."
      action={<Button variant="outline">Read more</Button>}
    >
      <div className="grid gap-4 medium:grid-cols-3">
        {articles.map((article) => (
          <article
            key={article.title}
            className="rounded-[1.75rem] border border-slate-100 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-xl"
          >
            <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-3xl">
              {article.icon}
            </div>
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-emerald-600">
              <span>{article.category}</span>
              <span>•</span>
              <span>{article.readTime}</span>
            </div>
            <h3 className="text-xl font-black text-slate-950">
              {article.title}
            </h3>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              {article.excerpt}
            </p>
          </article>
        ))}
      </div>
    </Section>
  )
}
