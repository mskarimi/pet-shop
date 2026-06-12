import { Badge, Button, Container } from "@components/ui"
import { HomeLink } from "../components/home-link"

export function CampaignSection({ countryCode }: { countryCode: string }) {
  return (
    <section className="py-8 small:py-12">
      <Container>
        <div className="relative overflow-hidden rounded-[2rem] bg-slate-950 p-6 text-white shadow-2xl small:p-10">
          <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-400/20 blur-2xl" />
          <div className="relative grid gap-8 small:grid-cols-[1fr_320px] small:items-center">
            <div>
              <Badge variant="white">Limited-time offer</Badge>
              <h2 className="mt-5 max-w-3xl text-3xl font-black tracking-tight small:text-5xl">
                Make replenishment effortless with subscribe-and-save bundles.
              </h2>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
                Combine food, litter, treats, and supplements into a flexible
                routine basket. Pause or adjust anytime.
              </p>
              <div className="mt-8">
                <HomeLink countryCode={countryCode} href="/categories">
                  <Button size="lg">Start a routine</Button>
                </HomeLink>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-center">
              {["Food", "Litter", "Treats", "Care"].map((item, index) => (
                <div
                  key={item}
                  className="rounded-3xl bg-white/10 p-5 backdrop-blur"
                >
                  <div className="text-4xl">
                    {["🥣", "✨", "🦴", "🧴"][index]}
                  </div>
                  <div className="mt-3 text-sm font-bold">{item}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
