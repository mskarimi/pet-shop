import { getBaseURL } from "@lib/util/env"
import { ReactQueryProvider } from "@lib/react-query"
import type { Metadata } from "next"
import type { ReactNode } from "react"
import "@styles/globals.css"
import "@styles/fonts.css"
import TranslationsProvider from "@lib/i18n/TranslationsProvider"
import AppToaster from "@modules/common/components/toaster"
import ReloadScrollReset from "@modules/common/components/reload-scroll-reset"
import { RELOAD_SCROLL_RESET_SCRIPT } from "@modules/common/components/reload-scroll-reset/script"
import { t } from "@lib/i18n"
import { initTranslations } from "@lib/i18n/server"
import { i18nConfig } from "@lib/i18n/i18n.config"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
  applicationName: t("brand.name"),
  openGraph: {
    siteName: t("brand.name"),
  },
}

export default async function RootLayout(props: { children: ReactNode }) {
  const { resources } = await initTranslations()

  return (
    <html lang="fa" dir="rtl" data-mode="light">
      <head>
        <script
          id="reload-scroll-reset"
          dangerouslySetInnerHTML={{ __html: RELOAD_SCROLL_RESET_SCRIPT }}
        />
      </head>
      <body className="font-iranSans antialiased">
        <TranslationsProvider
          resources={resources}
          locale={i18nConfig.defaultLanguage}
          namespaces={i18nConfig.namespaces}
        >
          <ReactQueryProvider>
            <ReloadScrollReset />
            <main className="relative">{props.children}</main>
            <AppToaster />
          </ReactQueryProvider>
        </TranslationsProvider>
      </body>
    </html>
  )
}
