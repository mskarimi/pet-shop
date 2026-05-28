import { getBaseURL } from "@lib/util/env"
import { ReactQueryProvider } from "@lib/react-query"
import { Metadata } from "next"
import "styles/globals.css"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
}

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="fa" dir="rtl" data-mode="light">
      <body>
        <ReactQueryProvider>
          <main className="relative">{props.children}</main>
        </ReactQueryProvider>
      </body>
    </html>
  )
}
