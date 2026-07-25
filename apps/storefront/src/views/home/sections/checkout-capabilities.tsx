import { Container } from "@components/ui"
import { t } from "@lib/i18n"
import Link from "next/link"

export function CheckoutCapabilities() {
  return (
    <section
      className="pb-12 pt-4 small:pb-16"
      aria-labelledby="home-shopping-links-title"
    >
      <Container>
        <div className="rounded-large border border-border bg-muted p-5 small:flex small:items-center small:justify-between small:gap-6 small:p-8">
          <div>
            <h2
              id="home-shopping-links-title"
              className="text-xl-semi text-foreground"
            >
              {t("home.shoppingLinksTitle")}
            </h2>
            <p className="mt-2 text-base-regular text-muted-foreground">
              {t("home.shoppingLinksDescription")}
            </p>
          </div>
          <div className="mt-5 flex flex-wrap gap-3 small:mt-0">
            <Link
              href="/cart"
              className="inline-flex min-h-11 items-center rounded-rounded bg-primary px-4 text-base-semi text-primary-foreground hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {t("navigation.cart")}
            </Link>
            <Link
              href="/account"
              className="inline-flex min-h-11 items-center rounded-rounded border border-border bg-card px-4 text-base-semi text-foreground hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {t("navigation.account")}
            </Link>
          </div>
        </div>
      </Container>
    </section>
  )
}
