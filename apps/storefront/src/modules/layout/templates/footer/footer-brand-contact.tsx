import Image from "next/image"
import { t } from "@lib/i18n"
import { Text } from "@modules/common/components/ui"
import BrandLogo from "@modules/common/components/logo"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import MapPin from "@modules/common/icons/map-pin"

export const FooterBrandContact = () => (
  <div className="flex flex-col gap-y-5">
    <LocalizedClientLink
      href="/"
      className="flex items-center transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={t("brand.name")}
    >
      <BrandLogo label={t("brand.name")} className="w-[132px]" />
    </LocalizedClientLink>

    <Text className="max-w-md text-base-regular text-ui-fg-subtle">
      {t("footer.description")}
    </Text>

    <div
      id="footer-contact"
      className="flex flex-col gap-y-3 rounded-large border border-border bg-card p-4 text-small-regular text-muted-foreground shadow-sm"
    >
      <div className="flex items-start gap-x-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-rounded bg-accent text-primary"
          aria-hidden="true"
        >
          <MapPin size="18" />
        </span>
        <div className="flex flex-col gap-y-1">
          <span className="text-small leading-[1.3rem] font-medium text-foreground">
            {t("footer.contact.title")}
          </span>
          <span>{t("footer.contact.addressPlaceholder")}</span>
        </div>
      </div>
      <div className="grid gap-y-2 border-t border-border pt-3">
        <span>{t("footer.contact.phonePlaceholder")}</span>
        <span>{t("footer.contact.emailPlaceholder")}</span>
        <span>{t("footer.contact.hoursPlaceholder")}</span>
      </div>
    </div>

    <a
      href="https://trustseal.enamad.ir/?id=773085&Code=klHKVo6GhE9rsc63pXikjLgr7R7lN3yF"
      target="_blank"
      referrerPolicy="origin"
      className="inline-flex w-fit shrink-0 rounded-large focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <Image
        src="https://trustseal.enamad.ir/logo.aspx?id=773085&Code=klHKVo6GhE9rsc63pXikjLgr7R7lN3yF"
        alt={t("footer.enamadAlt")}
        width={100}
        height={110}
        loading="eager"
        unoptimized
        referrerPolicy="origin"
        className="h-auto w-auto max-h-[110px] max-w-[100px] shrink-0 cursor-pointer object-contain"
      />
    </a>
  </div>
)
