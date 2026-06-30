import { Button } from "@components/ui"
import { t } from "@lib/i18n"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export function SignInPrompt() {
  return (
    <div className="mb-4 grid gap-4 rounded-3xl bg-emerald-50 p-4 text-emerald-950 xsmall:grid-cols-[1fr_auto] xsmall:items-center">
      <div>
        <h2 className="text-base font-black">{t("cart.signInTitle")}</h2>
        <p className="mt-1 text-sm font-medium leading-6 text-emerald-800/80">
          {t("cart.signInDescription")}
        </p>
      </div>
      <Button asChild variant="outline" size="md" data-testid="sign-in-button">
        <LocalizedClientLink href="/account?callbackUrl=/cart">
          {t("cart.signIn")}
        </LocalizedClientLink>
      </Button>
    </div>
  )
}

