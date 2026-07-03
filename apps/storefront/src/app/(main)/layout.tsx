import { Metadata } from "next"

import { getBaseURL } from "@lib/util/env"
import BottomNavigation from "@modules/layout/components/bottom-navigation"
import Footer from "@modules/layout/templates/footer"
import Nav from "@modules/layout/templates/nav"

export const metadata: Metadata = {
  metadataBase: new URL(getBaseURL()),
}

export default function PageLayout(props: { children: React.ReactNode }) {
  return (
    <>
      <Nav />
      <div className="pb-24 md:pb-0">
        {props.children}
        <Footer />
      </div>
      <BottomNavigation />
    </>
  )
}
