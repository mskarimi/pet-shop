import { Button, Container, SearchInput, Slider } from "@components/ui"
import { trustHighlights } from "../constants"
import { HomeLink } from "../components/home-link"

export function HeroSection({ countryCode }: { countryCode: string }) {
  const slides = [
    <div
      key="fresh"
      className="grid min-h-[560px] items-center gap-10 rounded-[2rem] bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-400 p-6 text-white small:grid-cols-[1.05fr_0.95fr] small:p-12"
    >
      <div className="relative z-10 max-w-2xl">
        <p className="mb-4 inline-flex rounded-full bg-white/15 px-4 py-2 text-xs font-black uppercase tracking-[0.22em] backdrop-blur">
          Premium pet market
        </p>
        <h1 className="text-4xl font-black tracking-tight small:text-6xl">
          Everything your best friend needs, delivered beautifully.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-white/85 small:text-lg">
          Discover curated food, treats, care essentials, toys, and wellness
          picks in a clean shopping experience inspired by modern pet commerce.
        </p>
        <div className="mt-8 flex flex-col gap-3 xsmall:flex-row">
          <HomeLink countryCode={countryCode} href="/store">
            <Button variant="secondary" size="lg">
              Shop essentials
            </Button>
          </HomeLink>
          <HomeLink countryCode={countryCode} href="/store">
            <Button
              variant="outline"
              size="lg"
              className="border-white/30 bg-white/10 text-white hover:bg-white hover:text-emerald-700"
            >
              View campaigns
            </Button>
          </HomeLink>
        </div>
      </div>
      <div className="relative hidden small:block">
        <div className="absolute inset-6 rounded-full bg-white/20 blur-3xl" />
        <div className="relative grid aspect-square place-items-center rounded-[3rem] bg-white/15 text-[11rem] shadow-2xl backdrop-blur">
          🐶
        </div>
      </div>
    </div>,
    <div
      key="cat"
      className="grid min-h-[560px] items-center gap-10 rounded-[2rem] bg-gradient-to-br from-orange-400 via-amber-300 to-yellow-200 p-6 text-slate-950 small:grid-cols-[1fr_1fr] small:p-12"
    >
      <div className="max-w-2xl">
        <p className="mb-4 inline-flex rounded-full bg-white/50 px-4 py-2 text-xs font-black uppercase tracking-[0.22em]">
          Cat care edit
        </p>
        <h1 className="text-4xl font-black tracking-tight small:text-6xl">
          Fresh food, clean litter, happier routines.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-slate-700 small:text-lg">
          Build a balanced basket with bestselling nutrition, litter,
          supplements, and playful enrichment.
        </p>
        <div className="mt-8">
          <HomeLink countryCode={countryCode} href="/store">
            <Button size="lg" variant="secondary">
              Explore cat picks
            </Button>
          </HomeLink>
        </div>
      </div>
      <div className="hidden place-items-center rounded-[3rem] bg-white/35 text-[11rem] shadow-xl small:grid">
        🐈
      </div>
    </div>,
  ]

  return (
    <section className="bg-slate-50 pb-8 pt-5 small:pb-12">
      <Container>
        <div className="mb-5 grid gap-3 small:grid-cols-[1fr_360px]">
          <SearchInput
            placeholder="Search food, treats, toys, supplements…"
            aria-label="Search products"
          />
          <div className="hidden items-center justify-between rounded-full bg-white px-5 text-sm font-bold text-slate-600 shadow-sm ring-1 ring-slate-100 small:flex">
            <span>Free shipping over $49</span>
            <span className="text-emerald-600">Secure checkout</span>
          </div>
        </div>
        <Slider
          slides={slides}
          className="rounded-[2rem] shadow-xl shadow-emerald-950/10"
        />
        <div className="mt-5 grid gap-3 small:grid-cols-3">
          {trustHighlights.map((item) => (
            <div
              key={item.label}
              className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100"
            >
              <p className="text-3xl font-black text-slate-950">{item.value}</p>
              <p className="mt-1 text-sm font-semibold text-slate-500">
                {item.label}
              </p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  )
}
