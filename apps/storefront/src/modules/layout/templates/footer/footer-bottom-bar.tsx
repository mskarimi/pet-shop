import { t } from "@lib/i18n"
import { Text } from "@modules/common/components/ui"

export const FooterBottomBar = () => (
  <div className="flex flex-col gap-3 border-t border-border py-5 text-small-regular text-ui-fg-muted small:flex-row small:items-center small:justify-between">
    <Text className="text-small leading-5 font-normal">
      {t("footer.copyright", { year: new Date().getFullYear() })}
    </Text>
    <Text className="text-small leading-5 font-normal">
      {t("footer.bottomNote")}
    </Text>
  </div>
)
