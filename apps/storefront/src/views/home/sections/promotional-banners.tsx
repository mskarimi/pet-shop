import { Banner, Section } from "@components/ui"
import { promotionalBanners } from "../constants"

export function PromotionalBanners() {
  return (
    <Section className="py-6">
      <div className="grid gap-4 medium:grid-cols-2">
        {promotionalBanners.map((banner) => (
          <Banner key={banner.title} {...banner} />
        ))}
      </div>
    </Section>
  )
}
