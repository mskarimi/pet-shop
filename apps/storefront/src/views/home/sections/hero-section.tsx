import { Button, Container, SearchInput, Slider } from "@components/ui"
import { t } from "@lib/i18n"
import { trustHighlights } from "../constants"
import { HomeLink } from "../components/home-link"

export function HeroSection({ countryCode }: { countryCode: string }) {
  const slides = [
    <div
      key="fresh"
      className="grid min-h-[560px] items-center gap-10 rounded-[2rem] bg-gradient-to-br from-primary via-primary-hover to-brand-sage p-6 text-primary-foreground small:grid-cols-[1.05fr_0.95fr] small:p-12"
    >
      <div className="relative z-10 max-w-2xl">
        <p className="mb-4 inline-flex rounded-full bg-card/15 px-4 py-2 text-xs font-black uppercase tracking-[0.22em] backdrop-blur">
          {t("home.hero1Eyebrow")}
        </p>
        <h1 className="text-4xl font-black tracking-tight small:text-6xl">
          {t("home.hero1Title")}
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-primary-foreground/85 small:text-lg">
          {t("home.hero1Description")}
        </p>
        <div className="mt-8 flex flex-col gap-3 xsmall:flex-row">
          <HomeLink countryCode={countryCode} href="/categories">
            <Button variant="primary" size="lg">
              {t("home.shopEssentials")}
            </Button>
          </HomeLink>
          <HomeLink countryCode={countryCode} href="/categories">
            <Button
              variant="outline"
              size="lg"
              className="border-card/50 bg-card/10 text-primary-foreground hover:bg-card hover:text-primary"
            >
              {t("home.viewCampaigns")}
            </Button>
          </HomeLink>
        </div>
      </div>
      <div className="relative hidden small:block">
        <div className="absolute inset-6 rounded-full bg-card/20 blur-3xl" />
        <div className="relative grid aspect-square place-items-center rounded-[3rem] bg-card/15 text-[11rem] shadow-2xl backdrop-blur">
          🐶
        </div>
      </div>
    </div>,
    <div
      key="cat"
      className="grid min-h-[560px] items-center gap-10 rounded-[2rem] bg-gradient-to-br from-secondary via-secondary-hover to-accent p-6 text-card-foreground small:grid-cols-[1fr_1fr] small:p-12"
    >
      <div className="max-w-2xl">
        <p className="mb-4 inline-flex rounded-full bg-card/50 px-4 py-2 text-xs font-black uppercase tracking-[0.22em]">
          {t("home.hero2Eyebrow")}
        </p>
        <h1 className="text-4xl font-black tracking-tight small:text-6xl">
          {t("home.hero2Title")}
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground small:text-lg">
          {t("home.hero2Description")}
        </p>
        <div className="mt-8">
          <HomeLink countryCode={countryCode} href="/categories">
            <Button size="lg" variant="secondary">
              {t("home.exploreCat")}
            </Button>
          </HomeLink>
        </div>
      </div>
      <div className="hidden place-items-center rounded-[3rem] bg-card/35 text-[11rem] shadow-xl small:grid">
        🐈
      </div>
    </div>,
  ]

  return (
    <section className="bg-background pb-8 pt-5 small:pb-12">
      <Container>
        <div className="mb-5 grid gap-3 small:grid-cols-[1fr_360px]">
          <SearchInput
            placeholder={t("home.searchPlaceholder")}
            aria-label={t("home.searchAria")}
          />
          <div className="hidden items-center justify-between rounded-full bg-card px-5 text-sm font-bold text-muted-foreground shadow-sm ring-1 ring-border small:flex">
            <span>{t("home.freeShipping")}</span>
            <span className="text-primary">{t("home.secureCheckout")}</span>
          </div>
        </div>
        <Slider
          slides={slides}
          className="rounded-[2rem] shadow-xl shadow-primary/10"
        />
        <div className="mt-5 grid gap-3 small:grid-cols-3">
          {trustHighlights.map((item) => (
            <div
              key={item.label}
              className="rounded-3xl bg-card p-5 shadow-sm ring-1 ring-border"
            >
              <p className="text-3xl font-black text-card-foreground">{item.value}</p>
              <p className="mt-1 text-sm font-semibold text-muted-foreground">
                {item.label}
              </p>
            </div>
          ))}
        </div>
      </Container>
    </section>
  )
}
