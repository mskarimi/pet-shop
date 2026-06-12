import { Button } from "@components/ui"
import { HomeLink } from "../components/home-link"

export function MobileStickyActions({ countryCode }: { countryCode: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 shadow-2xl backdrop-blur small:hidden">
      <div className="grid grid-cols-2 gap-3">
        <HomeLink countryCode={countryCode} href="/categories">
          <Button className="w-full" variant="outline">
            Browse
          </Button>
        </HomeLink>
        <HomeLink countryCode={countryCode} href="/cart">
          <Button className="w-full">Cart</Button>
        </HomeLink>
      </div>
    </div>
  )
}
