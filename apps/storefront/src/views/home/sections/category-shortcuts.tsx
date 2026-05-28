import { CategoryCard, Section } from "@components/ui"
import { petCategories } from "../constants"

export function CategoryShortcuts({ countryCode }: { countryCode: string }) {
  return (
    <Section
      title="Shop by pet"
      description="Fast shortcuts to the most-loved categories, organized for daily pet-parent routines."
    >
      <div className="grid grid-cols-2 gap-4 small:grid-cols-3 medium:grid-cols-6">
        {petCategories.map((category) => (
          <CategoryCard
            key={category.title}
            {...category}
            href={`/${countryCode}${category.href}`}
          />
        ))}
      </div>
    </Section>
  )
}
