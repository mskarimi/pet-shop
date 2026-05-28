import { CategoryCard, Section } from "@components/ui"
import { t } from "@lib/i18n"
import { petCategories } from "../constants"

export function CategoryShortcuts({ countryCode: _countryCode }: { countryCode: string }) {
  return (
    <Section
      title={t("home.shopByPet")}
      description={t("home.shopByPetDescription")}
    >
      <div className="grid grid-cols-2 gap-4 small:grid-cols-3 medium:grid-cols-6">
        {petCategories.map((category) => (
          <CategoryCard
            key={category.title}
            {...category}
            href={category.href}
          />
        ))}
      </div>
    </Section>
  )
}
