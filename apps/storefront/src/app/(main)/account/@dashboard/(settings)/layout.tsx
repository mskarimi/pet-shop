import React from "react"
import AccountNav from "@modules/account/components/account-nav"

interface AccountLayoutProps {
  children: React.ReactNode
}
function SettingLayout({ children }: AccountLayoutProps) {
  return (
    <>
      <aside className="w-full small:sticky small:top-24 small:max-h-[calc(100vh-7rem)] small:w-72 small:max-w-72 small:shrink-0 medium:w-80 medium:max-w-80 small:self-start small:overflow-y-auto">
        <AccountNav />
      </aside>
      <div className="min-w-0 flex-1 min-h-[40dvh]">{children}</div>
    </>
  )
}

export default SettingLayout
