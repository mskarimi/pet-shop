import { Section } from "@components/ui"
import { brands } from "../constants"

export function BrandShowcase() {
  return (
    <Section
      eyebrow="Trusted selection"
      title="Beloved brands, curated in one place"
      description="A premium marketplace experience with recognizable pet-care names and easy discovery."
    >
      <div className="grid grid-cols-2 gap-3 small:grid-cols-4 medium:grid-cols-8">
        {brands.map((brand) => (
          <div
            key={brand}
            className="grid min-h-24 place-items-center rounded-3xl border border-slate-100 bg-white px-4 text-center text-sm font-black text-slate-700 shadow-sm transition hover:-translate-y-1 hover:border-emerald-200 hover:text-emerald-700 hover:shadow-lg"
          >
            {brand}
          </div>
        ))}
      </div>
    </Section>
  )
}
