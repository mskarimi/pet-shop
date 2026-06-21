"use client"

import { Button, Container, Input } from "@components/ui"

export function NewsletterSection() {
  return (
    <section className="pb-12 pt-6 small:pb-16">
      <Container>
        <div className="grid gap-6 rounded-[2rem] bg-gradient-to-br from-emerald-50 to-sky-50 p-6 ring-1 ring-emerald-100 small:grid-cols-[1fr_420px] small:items-center small:p-10">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.24em] text-emerald-600">
              Pet parent club
            </p>
            <h2 className="mt-3 text-3xl font-black tracking-tight text-slate-950 small:text-4xl">
              Get smarter offers and care reminders.
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              Join for product launches, campaign alerts, and seasonal pet-care
              checklists.
            </p>
          </div>
          <form
            className="flex flex-col gap-3 xsmall:flex-row"
            action="/api/newsletter"
          >
            <Input
              className="bg-white"
              type="email"
              name="email"
              placeholder="you@example.com"
              aria-label="Email address"
              required
            />
            <Button type="submit" size="lg">
              Subscribe
            </Button>
          </form>
        </div>
      </Container>
    </section>
  )
}
